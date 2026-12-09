import { runBlobCrawlAndTrack } from '../../server/netlifyCrawl.js';

// 10:00 AM IST (UTC+5:30) = 04:30 UTC
export default async () => {
  const res = await runBlobCrawlAndTrack({
    trigger: 'Scheduled 10:00 AM',
    forceRefresh: true,
    respectScheduleToggle: true,
  });
  console.log('[Netlify Cron 10:00 AM IST]', res.newlyDiscoveredCount, 'new jobs');
};

export const config = {
  schedule: '30 4 * * *',
};
