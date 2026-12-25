import { findSkills, matchSkills } from './skills'

it('finds the skills a posting names, however they are written', () => {
  const posting = `Design and code applications using C#, Visual Basic, SQL and PLC languages
(Siemens, Allen-Bradley, Beckhoff, HMIs etc.). Software Engineering (Python). Familiarity with
APIs, command-line tools, and Git. LLM Orchestration, Foundation Models. English C1.`
  expect(findSkills(posting)).toEqual([
    'C#',
    'Visual Basic',
    'SQL',
    'PLC',
    'Siemens',
    'Allen-Bradley',
    'Beckhoff',
    'HMI',
    'Python',
    'APIs',
    'Command line',
    'Git',
    'LLMs',
    'LLM orchestration',
    'Foundation models',
    'English',
  ])
})

it('does not take everyday words for skills', () => {
  const text = `Go above and beyond, react to change, and excel at your work. You will Excel in a
swift team and express yourself. The rest is up to you. English level C1. Plan C is fine.`
  expect(findSkills(text)).toEqual(['English'])
})

it.each([
  ['Python, Go, Rust', ['Python', 'Go', 'Rust']],
  ['C/C++ and R programming', ['C', 'C++', 'R']],
  ['JavaScript only', ['JavaScript']],
  ['React Native apps', ['React Native']],
  ['Microsoft SQL Server', ['SQL Server']],
  ['ASP.NET and .NET', ['.NET']],
  ['GitHub', ['GitHub']],
  ['work\u{fb02}ows in Air\u{fb02}ow', ['Airflow']],
])('reads %s', (text, skills) => {
  expect(findSkills(text)).toEqual(skills)
})

it('compares a posting with a resume, across spellings', () => {
  const posting = 'Kubernetes, PostgreSQL, React and REST APIs. Kafka is a plus.'
  const resume = 'Built RESTful services on Postgres and K8s with a ReactJS front end.'
  expect(matchSkills(posting, resume)).toEqual({
    matched: ['Kubernetes', 'PostgreSQL', 'React', 'REST APIs'],
    missing: ['Kafka'],
  })
})

it('keeps every skill the posting asks for, except a vaguer name for the same one', () => {
  const posting = 'AI Agents & Workflow Integration, LLM Orchestration, REST APIs'
  expect(matchSkills(posting, '').missing).toEqual([
    'AI agents',
    'LLMs',
    'LLM orchestration',
    'REST APIs',
  ])
})
