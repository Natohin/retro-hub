import { parentPort, workerData } from 'node:worker_threads'
import { walkDisks, type WalkRequest } from './walk'

parentPort?.postMessage(walkDisks(workerData as WalkRequest))
