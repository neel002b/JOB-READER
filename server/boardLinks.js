/**
 * Generates pre-filtered deep links to major Indian & global tech job boards
 * tailored to the candidate's parsed resume skills and location.
 */
export function buildBoardLinks(profile) {
  const skills = new Set(profile?.skillNames || []);
  const hasLaravel = skills.has('Laravel');
  const hasReact = skills.has('React.js');
  const hasOpenAI = skills.has('OpenAI API') || skills.has('AI / LLM Integration');
  const hasFilament = skills.has('Filament');

  const primaryQuery = hasLaravel && hasReact
    ? 'Laravel React Full Stack'
    : (profile?.headline || 'Full Stack Developer');

  const aiQuery = hasOpenAI
    ? `${hasLaravel ? 'Laravel' : 'Full Stack'} OpenAI`
    : primaryQuery;

  const q = encodeURIComponent(primaryQuery);
  const qLaravel = encodeURIComponent(hasLaravel ? 'Laravel' : primaryQuery);
  const qAi = encodeURIComponent(aiQuery);

  return [
    {
      board: 'Larajobs',
      region: 'Global Remote',
      focus: 'Official Laravel & PHP roles',
      query: hasLaravel ? 'Laravel + React / Inertia' : primaryQuery,
      url: 'https://larajobs.com/',
    },
    {
      board: 'LinkedIn Jobs',
      region: 'India & Remote',
      focus: 'Laravel + React Full Stack (2+ yrs)',
      query: primaryQuery,
      url: `https://www.linkedin.com/jobs/search/?keywords=${q}&location=India&f_WT=2`,
    },
    {
      board: 'Naukri',
      region: 'Ahmedabad & Remote India',
      focus: 'Local Gujarat & India tech roles',
      query: 'Laravel React Developer',
      url: `https://www.naukri.com/${hasLaravel ? 'laravel-react' : 'full-stack-developer'}-jobs-in-ahmedabad`,
    },
    {
      board: 'Wellfound',
      region: 'Startups · Remote / India',
      focus: 'AI-enabled startups & SaaS teams',
      query: aiQuery,
      url: `https://wellfound.com/jobs?q=${qAi}`,
    },
    {
      board: 'Instahyre',
      region: 'India Product Companies',
      focus: 'Full stack product engineering',
      query: primaryQuery,
      url: 'https://www.instahyre.com/search-jobs/',
    },
    {
      board: 'Hirist.tech',
      region: 'India Tech Hiring',
      focus: hasFilament ? 'Laravel, Filament, React & AWS' : 'PHP, Laravel & React',
      query: qLaravel,
      url: `https://www.hirist.tech/search/${qLaravel}`,
    },
    {
      board: 'RemoteOK',
      region: 'Worldwide Remote',
      focus: 'Async global engineering roles',
      query: hasLaravel ? 'remote-laravel+react-jobs' : 'remote-dev-jobs',
      url: hasLaravel
        ? 'https://remoteok.com/remote-laravel-jobs'
        : 'https://remoteok.com/remote-dev-jobs',
    },
    {
      board: 'Indeed India',
      region: 'India / Gujarat',
      focus: 'PHP / Laravel / Full Stack',
      query: primaryQuery,
      url: `https://in.indeed.com/jobs?q=${q}&l=Ahmedabad%2C+Gujarat`,
    },
  ];
}
