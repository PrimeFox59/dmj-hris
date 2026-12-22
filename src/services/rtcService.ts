// Client Service for Server RTC Time Lock & Real-Time SSE Synchronization
// Single Source of Truth for Anti-Tamper Clock and Live Multi-Device Sync

export interface ServerTimeState {
  serverTimeMs: number;
  timeDriftMs: number;
  isSynced: boolean;
  isClockTampered: boolean;
  serverWibString: string;
}

export type RealtimeEventType = 
  | 'ATTENDANCE_SAVED' 
  | 'APPROVAL_UPDATED' 
  | 'APPROVAL_SUBMITTED'
  | 'EMPLOYEE_SAVED' 
  | 'EMPLOYEE_UPDATED'
  | 'SALARY_RULES_UPDATED' 
  | 'WORK_CALENDAR_UPDATED'
  | 'WORK_CALENDAR_PERIOD_TOGGLED'
  | 'PROJECT_SAVED'
  | 'AUDIT_LOG_ADDED'
  | 'CASUAL_ATTENDANCE_RECORDED'
  | 'CASUAL_ATTENDANCE_DELETED'
  | 'CASUAL_WORKER_SAVED'
  | 'RTC_RECONNECTED'
  | 'DATABASE_RESET'
  | string;

export interface RealtimePacket {
  type: RealtimeEventType;
  payload: any;
  serverTimeMs: number;
  serverTimestamp: string;
}

class RtcManager {
  private timeDriftMs: number = 0;
  private isSynced: boolean = false;
  private syncSeq: number = 0;
  private readonly MAX_VALID_RTT_MS = 10000;
  private readonly SYNC_TIMEOUT_MS = 5000;
  private syncTimer: any = null;
  private ws: WebSocket | null = null;
  private eventSource: EventSource | null = null;
  private reconnectTimer: any = null;
  private protocol: 'websocket' | 'sse' = 'websocket';
  private listeners: Map<string, Set<(packet: RealtimePacket) => void>> = new Map();
  private statusListeners: Set<(connected: boolean) => void> = new Set();
  private isLiveConnected: boolean = false;
  private hasEverConnected: boolean = false;

  constructor() {
    this.syncServerTime();
    // Re-sync authoritative server clock every 60 seconds
    this.syncTimer = setInterval(() => this.syncServerTime(), 60000);
    this.initRealtimeStream();

    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.syncServerTime();
        if (this.getAuthToken() && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
          this.initRealtimeStream();
        }
      });

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          this.syncServerTime();
          if (this.getAuthToken() && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
            this.initRealtimeStream();
          }
        }
      });

      window.addEventListener('prime_hris_auth_changed', () => {
        if (this.getAuthToken()) {
          this.initRealtimeStream();
        } else {
          this.disconnectRealtimeStream();
        }
      });
    }
  }

  private getAuthToken(): string | null {
    if (typeof window === 'undefined') return null;
    try {
      return localStorage.getItem('prime_hris_token');
    } catch (e) {
      return null;
    }
  }

  private disconnectRealtimeStream() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try { this.ws.close(); } catch (e) {}
      this.ws = null;
    }
    if (this.eventSource) {
      try { this.eventSource.close(); } catch (e) {}
      this.eventSource = null;
    }
    this.isLiveConnected = false;
    this.notifyStatus(false);
  }

  // ========================================================
  // 1. AUTHORITATIVE SERVER RTC CLOCK (ANTI-TAMPER)
  // ========================================================
  public async syncServerTime(): Promise<number> {
    const seq = ++this.syncSeq;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), this.SYNC_TIMEOUT_MS) : null;
    const clientSendTime = Date.now();
    try {
      const res = await fetch('/api/server-time', {
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {})
      });
      if (res.ok) {
        const data = await res.json();
        const clientReceiveTime = Date.now();
        if (seq !== this.syncSeq) return this.timeDriftMs;
        if (!Number.isFinite(data?.serverTimeMs) || data.serverTimeMs <= 0) return this.timeDriftMs;

        const rttMs = clientReceiveTime - clientSendTime;
        if (rttMs < 0 || rttMs > this.MAX_VALID_RTT_MS) {
          console.warn('[RTC] Ignoring stale server clock sync sample', { rttMs });
          return this.timeDriftMs;
        }

        // Exact NTP drift calculation
        const authoritativeServerTime = data.serverTimeMs + rttMs / 2;
        this.timeDriftMs = authoritativeServerTime - clientReceiveTime;
        this.isSynced = true;
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('prime_hris_time_synced', {
            detail: { timeDriftMs: this.timeDriftMs, rttMs }
          }));
        }
        return this.timeDriftMs;
      }
    } catch (e) {
      console.warn('[RTC] Server clock sync fallback', e);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
    return this.timeDriftMs;
  }

  /**
   * Returns authoritative Date object locked to Server RTC (Asia/Jakarta WIB)
   * Prevents employees from tampering with their device clock.
   */
  public getServerNow(): Date {
    return new Date(Date.now() + this.timeDriftMs);
  }

  /**
   * Checks if employee's local device clock has been manipulated by > 90 seconds
   */
  public isDeviceClockTampered(): boolean {
    return Math.abs(this.timeDriftMs) > 90000;
  }

  public getTimeDriftSeconds(): number {
    return Math.round(this.timeDriftMs / 1000);
  }

  public getWibTimeParts(date: Date = this.getServerNow()): { hours: number; minutes: number; seconds: number; totalMinutes: number } {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).formatToParts(date);
    const getPart = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(p => p.type === type)?.value || 0);
    const rawHours = getPart('hour');
    const hours = rawHours === 24 ? 0 : rawHours;
    const minutes = getPart('minute');
    const seconds = getPart('second');
    return { hours, minutes, seconds, totalMinutes: hours * 60 + minutes };
  }

  public formatWibClock(): string {
    const now = this.getServerNow();
    return now.toLocaleTimeString('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }) + ' WIB';
  }

  // ========================================================
  // 2. REAL-TIME DATA SYNCHRONIZATION (NATIVE WEBSOCKET ENGINE)
  // ========================================================
  public initRealtimeStream() {
    if (typeof window === 'undefined') return;
    if (!this.getAuthToken()) {
      this.disconnectRealtimeStream();
      return;
    }

    // Use native WebSocket if available
    if (typeof window.WebSocket !== 'undefined') {
      this.initWebSocket();
      return;
    }

    // Fallback to SSE
    this.initSseFallback();
  }

  private initWebSocket() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch (e) {
        // ignore
      }
      this.ws = null;
    }

    const token = this.getAuthToken();
    if (!token) return;

    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => {
        this.protocol = 'websocket';
        this.isLiveConnected = true;
        this.notifyStatus(true);
        if (this.hasEverConnected) {
          this.dispatchPacket({
            type: 'RTC_RECONNECTED',
            payload: { protocol: 'websocket' },
            serverTimeMs: Date.now(),
            serverTimestamp: new Date().toISOString()
          });
        }
        this.hasEverConnected = true;
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
      };

      this.ws.onmessage = (event: MessageEvent) => {
        try {
          const packet: RealtimePacket = JSON.parse(event.data);
          if (packet.type === 'CONNECTED') {
            this.isLiveConnected = true;
            this.notifyStatus(true);
            return;
          }
          if (packet.type === 'HEARTBEAT_PING') {
            this.ws?.send(JSON.stringify({ type: 'PING' }));
            return;
          }
          this.dispatchPacket(packet);
        } catch (err) {
          console.error('[RTC WS] Failed to parse realtime packet', err);
        }
      };

      this.ws.onclose = () => {
        this.isLiveConnected = false;
        this.notifyStatus(false);
        this.scheduleReconnect();
      };

      this.ws.onerror = (err) => {
        console.warn('[RTC WS] Connection error, will retry...', err);
        this.isLiveConnected = false;
        this.notifyStatus(false);
      };
    } catch (err) {
      console.warn('[RTC WS] Initialization failed, using SSE fallback', err);
      this.initSseFallback();
    }
  }

  private initSseFallback() {
    if (typeof window.EventSource === 'undefined') return;

    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }

    const token = this.getAuthToken();
    if (!token) return;

    try {
      this.eventSource = new EventSource(`/api/realtime/stream?token=${encodeURIComponent(token)}`);
      this.protocol = 'sse';

      this.eventSource.addEventListener('connected', () => {
        this.isLiveConnected = true;
        this.notifyStatus(true);
        if (this.hasEverConnected) {
          this.dispatchPacket({
            type: 'RTC_RECONNECTED',
            payload: { protocol: 'sse' },
            serverTimeMs: Date.now(),
            serverTimestamp: new Date().toISOString()
          });
        }
        this.hasEverConnected = true;
      });

      this.eventSource.addEventListener('message', (event: MessageEvent) => {
        try {
          const packet: RealtimePacket = JSON.parse(event.data);
          this.dispatchPacket(packet);
        } catch (err) {
          console.error('[RTC SSE] Failed to parse realtime packet', err);
        }
      });

      this.eventSource.onerror = () => {
        this.isLiveConnected = false;
        this.notifyStatus(false);
      };
    } catch (err) {
      this.isLiveConnected = false;
      this.notifyStatus(false);
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.initWebSocket();
    }, 3000);
  }

  public getActiveProtocol(): 'websocket' | 'sse' {
    return this.protocol;
  }

  public sendPacket(type: string, payload: any): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type, payload, clientTimeMs: Date.now() }));
      return true;
    }
    return false;
  }

  public subscribe(eventType: RealtimeEventType | '*', callback: (packet: RealtimePacket) => void): () => void {
    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, new Set());
    }
    this.listeners.get(eventType)!.add(callback);

    return () => {
      this.listeners.get(eventType)?.delete(callback);
    };
  }

  public onConnectionChange(callback: (connected: boolean) => void): () => void {
    this.statusListeners.add(callback);
    callback(this.isLiveConnected);
    return () => {
      this.statusListeners.delete(callback);
    };
  }

  public getIsConnected(): boolean {
    return this.isLiveConnected;
  }

  private dispatchPacket(packet: RealtimePacket) {
    // Specific listeners
    const specificListeners = this.listeners.get(packet.type);
    if (specificListeners) {
      specificListeners.forEach(cb => cb(packet));
    }
    // Wildcard listeners
    const allListeners = this.listeners.get('*');
    if (allListeners) {
      allListeners.forEach(cb => cb(packet));
    }
  }

  private notifyStatus(connected: boolean) {
    this.statusListeners.forEach(cb => cb(connected));
  }
}

export const rtcService = new RtcManager();
