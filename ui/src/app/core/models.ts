import type { components } from './api-types';

/** One dashboard tab, as GET api/tabs returns it (generated from the API's OpenAPI: npm run api-types). */
export type Tab = components['schemas']['Tab'];
export type TabList = components['schemas']['TabList'];

/** GET api/gpu-queues: the run broker's status, cut down to what the GPU queues page shows. */
export type GpuQueues = components['schemas']['GpuQueues'];
export type GpuDepth = components['schemas']['Depth'];
export type GpuClaim = components['schemas']['Claim'];
