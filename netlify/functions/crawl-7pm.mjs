import { runBlobCrawlAndTrack } from '../../server/netlifyCrawl.js';

// 7:00 PM IST (UTC+5:30) = 13:30 UTC
export default async () => {
  const res = await runBlobCrawlAndTrack({
    trigger: 'Scheduled 7:00 PM',
    forceRefresh: true,
    respectScheduleToggle: true,
  });
  console.log('[Netlify Cron 7:00 PM IST]', res.newlyDiscoveredCount, 'new jobs');
};

export const config = {
  schedule: '30 13 * * *',
};
