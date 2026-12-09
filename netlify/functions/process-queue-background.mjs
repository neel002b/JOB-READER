import { BLOB_KEYS } from '../../server/netlifyCrawl.js';
import { readBlobJson, writeBlobJson } from '../../server/netlifyStore.js';
import { processQueueSequentially } from '../../server/postQueue.js';

export default async () => {
  const res = await processQueueSequentially({
    readQueue: () => readBlobJson(BLOB_KEYS.QUEUE, []),
    writeQueue: (q) => writeBlobJson(BLOB_KEYS.QUEUE, q),
    readPosts: () => readBlobJson(BLOB_KEYS.POSTS, []),
    writePosts: (p) => writeBlobJson(BLOB_KEYS.POSTS, p),
    paceMs: 8000,
    maxItems: 25,
  });
  console.log('[Background Queue Worker] Processed:', res.processedCount);
};

export const config = {
  background: true,
  path: '/api/posts/queue/process-background',
};
