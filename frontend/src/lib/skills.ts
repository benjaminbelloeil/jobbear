/**
 * Skills a job posting can ask for, and how people write them.
 *
 * A plain list, not AI: the same posting always gives the same answer, nothing leaves the
 * browser, and it can't invent a skill. A skill that isn't listed here is simply not compared.
 *
 * Each entry is a name, or [name, other ways to write it]. Upper and lower case only matter for
 * the words in EXACT, which are also everyday words ("excel at", "go", "spark").
 */
type Entry = string | [name: string, ...also: string[]]

// prettier-ignore
const SKILLS: Entry[] = [
  // Languages
  'Python', ['JavaScript', 'JS', 'ECMAScript'], ['TypeScript', 'TS'], 'Java', ['C#', 'C Sharp'],
  ['C++', 'CPP'], ['Go', 'Golang'], 'Rust', 'Ruby', 'PHP', 'Kotlin', 'Swift', 'Scala', 'R', 'C',
  'MATLAB', 'Perl', 'Dart', 'Elixir', 'Haskell', 'Lua', 'Objective-C', 'Visual Basic', 'VBA',
  'COBOL', 'Solidity', ['Bash', 'Shell scripting', 'Shell scripts'], 'PowerShell', 'SQL', 'HTML',
  'CSS', ['Sass', 'SCSS'], 'Assembly',
  // Web and mobile
  ['React', 'React.js', 'ReactJS'], 'React Native', ['Next.js', 'NextJS'], ['Vue', 'Vue.js', 'VueJS'],
  ['Angular', 'AngularJS'], 'Svelte', ['Node.js', 'NodeJS', 'Node'], ['Express.js', 'ExpressJS'],
  ['NestJS', 'Nest.js'], 'Django', 'Flask', 'FastAPI', ['Spring Boot', 'Spring Framework', 'Spring MVC'],
  ['Ruby on Rails', 'Rails'], 'Laravel', ['.NET', 'dotnet', 'ASP.NET'], ['Tailwind CSS', 'Tailwind'],
  'Redux', 'jQuery', 'Flutter', 'iOS', 'Android', 'SwiftUI', 'WordPress', 'Shopify',
  ['REST APIs', 'REST API', 'RESTful', 'REST'], 'GraphQL', 'gRPC', ['WebSockets', 'WebSocket'],
  ['APIs', 'API'], 'Microservices', ['Accessibility', 'WCAG', 'a11y'],
  // Data
  ['PostgreSQL', 'Postgres'], 'MySQL', ['SQL Server', 'MSSQL', 'T-SQL'], 'SQLite', 'MongoDB', 'Redis',
  'Cassandra', 'DynamoDB', 'Elasticsearch', 'Snowflake', 'BigQuery', 'Redshift', 'Databricks',
  ['Spark', 'Apache Spark', 'PySpark'], 'Hadoop', 'Kafka', 'RabbitMQ', 'Airflow', 'dbt', ['ETL', 'ELT'],
  ['Data pipelines', 'Data pipeline'], ['Data modeling', 'Data modelling'], 'Data analysis',
  ['Data visualization', 'Data visualisation'], 'Tableau', 'Power BI', 'Looker', 'pandas', 'NumPy',
  'Statistics', ['A/B testing', 'A/B tests'],
  // AI
  'Machine learning', 'Deep learning', ['LLMs', 'LLM', 'Large language models', 'Large language model'],
  ['Generative AI', 'GenAI', 'Gen AI'], ['AI agents', 'AI agent', 'Agentic AI', 'Agentic', 'LLM agents'],
  ['Foundation models', 'Foundation model'], ['RAG', 'Retrieval-augmented generation'],
  'Prompt engineering', ['LLM orchestration', 'AI orchestration'], 'LangChain', 'LangGraph', 'PyTorch',
  'TensorFlow', ['scikit-learn', 'sklearn'], 'Keras', 'OpenCV', 'Computer vision',
  ['NLP', 'Natural language processing'], 'Hugging Face', 'MLOps',
  // Cloud and tools
  ['AWS', 'Amazon Web Services'], 'Azure', ['Google Cloud', 'GCP', 'Google Cloud Platform'], 'Docker',
  ['Kubernetes', 'K8s'], 'Terraform', 'Ansible', 'Jenkins', 'GitHub Actions',
  ['CI/CD', 'CI', 'Continuous integration'], 'Git', 'GitHub', 'GitLab', 'Linux', 'Unix',
  ['Command line', 'Command-line tools', 'CLI'], 'Nginx', ['Serverless', 'AWS Lambda'], 'Prometheus',
  'Grafana', 'Datadog', 'DevOps', ['Observability', 'Monitoring tools'], ['Distributed systems', 'Distributed system'],
  // Testing and ways of working
  ['Unit testing', 'Unit tests', 'Unit test'], ['Test automation', 'Automated testing', 'Automated tests'],
  'pytest', 'Jest', 'Cypress', 'Playwright', 'Selenium', ['Agile', 'Agile methodologies'], 'Scrum',
  'Kanban', 'Jira', 'Confluence', 'Code review', ['Object-oriented programming', 'OOP', 'Object-oriented'],
  'Data structures', 'Algorithms', 'System design',
  // Security
  'Cybersecurity', ['Penetration testing', 'Pentesting'], 'SIEM', 'OAuth', 'GDPR', 'ISO 27001', 'SOC 2',
  // Hardware and industry
  ['PLC', 'PLCs', 'PLC programming'], ['HMI', 'HMIs'], 'SCADA', 'Siemens', 'Allen-Bradley', 'Beckhoff',
  ['Embedded systems', 'Embedded software'], 'FPGA', 'Verilog', 'VHDL', 'Arduino', 'Raspberry Pi',
  ['IoT', 'Internet of Things'], ['ROS', 'ROS2', 'ROS 2'], 'Robotics', 'AutoCAD', 'SolidWorks', 'CATIA',
  'Simulink', 'LabVIEW', ['WMS', 'Warehouse management systems', 'Warehouse management system'],
  ['ERP', 'ERP systems'], 'SAP', 'Six Sigma', 'Lean manufacturing',
  // Design
  'Figma', 'Sketch', 'Photoshop', 'Illustrator', 'InDesign', 'Adobe XD', 'After Effects',
  ['UX design', 'User experience design', 'UX/UI', 'UI/UX'], ['User research', 'UX research'],
  ['Prototyping', 'Prototypes'], 'Wireframing', 'Design systems',
  // Business
  ['Excel', 'Microsoft Excel'], ['PowerPoint', 'Microsoft PowerPoint'], 'Google Sheets',
  ['Microsoft Office', 'MS Office', 'Office 365', 'Microsoft 365'], 'Salesforce', 'HubSpot',
  ['CRM', 'CRMs'], ['SEO', 'Search engine optimization'], 'SEM', 'Google Analytics', 'Google Ads',
  'Copywriting', ['Email marketing', 'Email campaigns'], 'Social media', 'Content marketing',
  'Project management', 'Product management', 'Stakeholder management', 'Account management',
  'Customer service', 'Customer support', 'Technical support', 'Cold calling', 'Negotiation',
  'Accounting', 'Bookkeeping', ['Financial modeling', 'Financial modelling'], 'Financial analysis',
  'Budgeting', 'Forecasting', 'QuickBooks', 'Payroll', 'Recruiting', 'Onboarding', 'PMP', 'Zendesk',
  // Spoken languages
  ['English', 'Inglés'], ['Spanish', 'Español', 'Castellano'], ['German', 'Deutsch', 'Alemán'],
  ['French', 'Français', 'Francés'], ['Italian', 'Italiano'], ['Portuguese', 'Português', 'Portugués'],
  ['Mandarin', 'Chinese'], 'Japanese', 'Dutch',
]

/** Everyday words when written small, so these only count exactly as written here. */
// prettier-ignore
const EXACT = new Set([
  'Go', 'R', 'C', 'Rust', 'Ruby', 'Swift', 'Dart', 'Scala', 'Assembly', 'JS', 'TS', 'React', 'Express',
  'Node', 'Rails', 'Angular', 'Vue', 'Flask', 'Spark', 'REST', 'CI', 'RAG', 'Excel', 'Sketch',
  'Illustrator', 'Unity', 'SAP', 'ROS', 'Looker', 'SEM', 'ELT', 'Jest', 'Cypress', 'Playwright',
  'Lua', 'Perl', 'Beckhoff',
])

/** Too short or common even with the capital, so these must also stand in a list: "Python, Go". */
const LISTED = new Set(['Go', 'R', 'C'])
const LIST_BEFORE = '(?<=[,/(;|•·]\\s?|\\b(?:and|or|y|o|und|oder)\\s)'
const LIST_AFTER = '(?=\\s?[,/);|•·]|\\s(?:and|or|y|o|und|oder)\\s|\\s(?:programming|language))'

/** Not the skill, although the word is there. */
const NOT_FOLLOWED: Record<string, string> = {
  Excel: '\\s(?:in|at|as)\\b',
  SQL: '\\sServer\\b',
  React: '\\s(?:Native\\b|to\\b|quickly\\b)',
}

/** Left out when the more exact skill is there too: "REST APIs" says it all. */
const COVERED_BY: Record<string, string[]> = {
  APIs: ['REST APIs', 'GraphQL'],
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

function matcher(word: string): RegExp {
  const letters = escape(word).replace(/[\s-]+/g, '[\\s-]+')
  const not = NOT_FOLLOWED[word] ? `(?!${NOT_FOLLOWED[word]})` : ''
  // A whole word: "Java" is not in "JavaScript", "C" is not in "C++" or "C1".
  const whole = `(?<![\\p{L}\\p{N}_.+#])${letters}(?![\\p{L}\\p{N}_+#])${not}`
  const source = LISTED.has(word) ? `(?:${LIST_BEFORE}${whole}|${whole}${LIST_AFTER})` : whole
  return new RegExp(source, EXACT.has(word) ? 'u' : 'iu')
}

const MATCHERS = SKILLS.map((entry) => {
  const words = typeof entry === 'string' ? [entry] : entry
  return { name: words[0]!, patterns: words.map(matcher) }
})

/** The skills a text names, in the order they first appear. */
export function findSkills(text: string): string[] {
  // NFKC turns the joined letters some PDFs use ("ﬁ") back into normal ones.
  const plain = text.normalize('NFKC')
  const found = new Map<string, number>()
  for (const { name, patterns } of MATCHERS) {
    const places = patterns.map((pattern) => plain.search(pattern)).filter((place) => place >= 0)
    if (places.length > 0) found.set(name, Math.min(...places))
  }
  return [...found.keys()].sort((a, b) => found.get(a)! - found.get(b)!)
}

/** Which of the posting's skills the resume names, and which it doesn't. */
export function matchSkills(posting: string, resume: string) {
  const all = findSkills(posting)
  const asked = all.filter((skill) => !COVERED_BY[skill]?.some((exact) => all.includes(exact)))
  const has = new Set(findSkills(resume))
  return {
    matched: asked.filter((skill) => has.has(skill)),
    missing: asked.filter((skill) => !has.has(skill)),
  }
}
