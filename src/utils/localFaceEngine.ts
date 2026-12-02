import * as faceapi from '@vladmandic/face-api';
import { Employee } from '../types';

let modelsLoaded = false;
let modelsLoadingPromise: Promise<void> | null = null;

// In-memory cache of employeeId -> array of { pose, descriptor }
const descriptorCache = new Map<string, Array<{ pose: string; descriptor: Float32Array }>>();

export async function ensureLocalFaceModels(): Promise<void> {
  if (modelsLoaded) return;
  if (modelsLoadingPromise) return modelsLoadingPromise;

  modelsLoadingPromise = (async () => {
    const modelUrl = '/models/face-api';
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(modelUrl),
      faceapi.nets.faceLandmark68Net.loadFromUri(modelUrl),
      faceapi.nets.faceRecognitionNet.loadFromUri(modelUrl),
    ]);
    modelsLoaded = true;
  })();

  return modelsLoadingPromise;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function getEmployeeDescriptors(emp: Employee): Promise<Array<{ pose: string; descriptor: Float32Array }>> {
  const cached = descriptorCache.get(emp.id);
  if (cached && cached.length > 0) return cached;

  const results: Array<{ pose: string; descriptor: Float32Array }> = [];
  const bio = (emp as any).biometric || (emp as any).biometricFace;

  // Prefer enrolled 4-pose images (front, right, left, smile)
  const poses: Array<{ key: string; src?: string }> = [];
  if (bio?.poses && typeof bio.poses === 'object') {
    for (const [key, val] of Object.entries(bio.poses)) {
      if (typeof val === 'string' && val.length > 0) {
        poses.push({ key, src: val });
      } else if (val && typeof (val as any).image === 'string') {
        poses.push({ key, src: (val as any).image });
      }
    }
  }
  if (poses.length === 0 && typeof emp.avatar === 'string' && emp.avatar.length > 0) {
    poses.push({ key: 'front', src: emp.avatar });
  }

  for (const p of poses) {
    if (!p.src) continue;
    try {
      const img = await loadImage(p.src);
      const det = await faceapi
        .detectSingleFace(img, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.4 }))
        .withFaceLandmarks()
        .withFaceDescriptor();
      if (det?.descriptor) {
        results.push({ pose: p.key, descriptor: det.descriptor });
      }
    } catch {
      // Skip unreadable/corrupt pose image
    }
  }

  if (results.length > 0) {
    descriptorCache.set(emp.id, results);
  }
  return results;
}

export interface LocalFaceMatchResult {
  status: 'NO_FACE' | 'MATCHED' | 'DENIED';
  matched: boolean;
  score: number;
  employee?: Employee;
  matchedPose?: string;
}

export async function matchFaceFromVideoLocal(
  video: HTMLVideoElement,
  employees: Employee[]
): Promise<LocalFaceMatchResult> {
  await ensureLocalFaceModels();

  const detection = await faceapi
    .detectSingleFace(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.45 }))
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!detection?.descriptor) {
    return { status: 'NO_FACE', matched: false, score: 0 };
  }

  const enrolled = employees.filter(
    e => ((e as any).hasBiometric || e.biometric?.isEnrolled || (e as any).biometricFace?.enrolled || (e as any).biometric?.poses) && e.status !== 'INACTIVE'
  );

  let bestEmp: Employee | undefined;
  let bestPose = 'front';
  let bestDist = Infinity;

  for (const emp of enrolled) {
    const descs = await getEmployeeDescriptors(emp);
    for (const item of descs) {
      const dist = faceapi.euclideanDistance(detection.descriptor, item.descriptor);
      if (dist < bestDist) {
        bestDist = dist;
        bestEmp = emp;
        bestPose = item.pose;
      }
    }
  }

  // Convert Euclidean distance (0.0 = identical, ~0.6 = threshold) to 0-100% score
  const score = bestDist === Infinity ? 0 : Math.max(0, Math.min(100, Math.round((1 - bestDist / 0.85) * 100)));

  if (bestEmp && bestDist <= 0.52 && score >= 70) {
    return {
      status: 'MATCHED',
      matched: true,
      score,
      employee: bestEmp,
      matchedPose: bestPose,
    };
  }

  return {
    status: 'DENIED',
    matched: false,
    score,
  };
}
