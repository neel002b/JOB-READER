import { getStore } from '@netlify/blobs';

const STORE_NAME = 'radar-state';

function openStore() {
  return getStore({ name: STORE_NAME, consistency: 'strong' });
}

export async function readBlobJson(key, fallback) {
  try {
    const store = openStore();
    const data = await store.get(key, { type: 'json' });
    return data ?? fallback;
  } catch (err) {
    console.error(`[Blobs] read error for ${key}:`, err.message);
    return fallback;
  }
}

export async function writeBlobJson(key, value) {
  const store = openStore();
  await store.setJSON(key, value);
  return value;
}
