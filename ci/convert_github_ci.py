"""Writes .gitlab-ci.yml from .github/workflows-disabled/ci.yml, so both CI systems run the same checks.
Run from the repo root:  python ci/convert_github_ci.py .github/workflows-disabled/ci.yml .gitlab-ci.yml

On the way it makes every test command write JUnit results under reports/, which GitLab shows on each
pipeline's Tests tab and the release report (quality/release_report.py) ties to the high-risk workflows.
"""
import yaml, re, sys
src = yaml.safe_load(open(sys.argv[1]))
jobs = src['jobs']

def shq(s):  # quote a step name for echo
    return "'" + s.replace("'", "'\"'\"'") + "'"

COUNTER = {}

def junit(job, run):
    """Rewrite test commands so each one also writes a JUnit file. Exit codes are unchanged."""
    def nxt(kind):
        COUNTER[(job, kind)] = COUNTER.get((job, kind), 0) + 1
        return f"$CI_PROJECT_DIR/reports/{kind}/{job}-{COUNTER[(job, kind)]}.xml"
    run = re.sub(r'\bnode --test ', lambda m: ("node --test --test-reporter=spec --test-reporter-destination=stdout "
                 "--test-reporter=$CI_PROJECT_DIR/quality/node-junit-reporter.mjs "
                 f"--test-reporter-destination={nxt('node')} "), run)
    run = re.sub(r'\bdeno test ', lambda m: f"deno test --junit-path={nxt('deno')} ", run)
    run = re.sub(r'\bpython -m unittest\b', lambda m: f"python -m xmlrunner --output-file {nxt('py')}", run)
    run = re.sub(r'psql -v ON_ERROR_STOP=1 -d ration -f (supabase/tests/\S+\.sql)', r'quality/bin/sqltest \1', run)
    return run

def steps_to_script(steps, skip_names=(), job=None):
    out = []
    for st in steps:
        if 'run' not in st:
            continue  # uses: actions are replaced by the image and the before_script
        name = st.get('name') or st['run'].strip().splitlines()[0][:100]
        run = st['run'].rstrip('\n').replace('${{ github.workspace }}', '$CI_PROJECT_DIR')
        if job:
            run = junit(job, run)
        env = st.get('env', {})
        wd = st.get('working-directory')
        prefix = ''.join(f'{k}={shq(str(v))} ' for k, v in env.items())
        cmd = run
        if env:
            cmd = f"export {' '.join(f'{k}={shq(str(v))}' for k,v in env.items())}\n{run}"
        if wd:
            cmd = f"cd {wd}\n{cmd}"
        if env or wd:
            cmd = "(\n" + cmd + "\n)"  # keep cd and env inside this step, as GitHub does
        line = f"echo {shq('== ' + name)}\n{cmd}"
        if st.get('continue-on-error'):
            line = f"{line} || echo 'allowed to fail'"
        out.append(line)
    return out

NPM = ["npm ci --cache .npm --prefer-offline --no-audit --no-fund"]
RESTORE = ("echo '== Put the GitHub workflows back where the release tests read them (this copy keeps them disabled)'\n"
           "cp -r .github/workflows-disabled .github/workflows\n"
           "cp .github/dependabot-disabled.yml .github/dependabot.yml")
NPM_CACHE = {'key': {'files': ['package-lock.json']}, 'paths': ['.npm/']}

gl = {
  'include': [{'local': 'ci/snowflake.gitlab-ci.yml'}, {'local': 'ci/quality.gitlab-ci.yml'}],
  'workflow': {'rules': [
      {'if': '$CI_PIPELINE_SOURCE == "merge_request_event"'},
      {'if': '$CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH'},
      {'if': '$CI_PIPELINE_SOURCE == "web"'}]},
  'stages': ['test', 'report'],
  'default': {'interruptible': True, 'retry': {'max': 1, 'when': ['runner_system_failure', 'stuck_or_timeout_failure']}},
}

gl['app'] = {'stage': 'test', 'image': 'node:22-bookworm', 'cache': NPM_CACHE, 'timeout': '45m',
    'before_script': NPM, 'script': [RESTORE] + steps_to_script(jobs['app']['steps'], job='app')[1:]}  # first run step is npm ci
gl['expo'] = {'stage': 'test', 'image': 'node:22-bookworm', 'cache': NPM_CACHE, 'allow_failure': True,
    'before_script': NPM, 'script': steps_to_script(jobs['expo']['steps'], job='expo')[1:]}
gl['functions'] = {'stage': 'test', 'image': 'node:22-bookworm',
    'before_script': ['npm install -g deno@2.9.6 --no-audit --no-fund', 'deno --version'],
    'script': steps_to_script(jobs['functions']['steps'], job='functions')}
gl['vision'] = {'stage': 'test', 'image': 'python:3.11-bookworm',
    'script': steps_to_script(jobs['vision']['steps'], job='vision')}
gl['ai'] = {'stage': 'test', 'image': 'python:3.11-bookworm',
    'variables': {'RATION_AI_HOME': '$CI_PROJECT_DIR/.ration-ai'},
    'script': steps_to_script(jobs['ai']['steps'], job='ai')}
pg = jobs['database']['services']['postgres']
gl['database'] = {'stage': 'test', 'image': 'node:22-bookworm', 'timeout': '45m',
    'services': [{'name': pg['image'], 'alias': 'postgres'}],
    'variables': {'POSTGRES_PASSWORD': 'postgres', 'PGHOST': 'postgres', 'PGUSER': 'postgres', 'PGPASSWORD': 'postgres'},
    'before_script': [
        'apt-get update -qq && apt-get install -y -qq postgresql-client > /dev/null',
        'for i in $(seq 1 30); do pg_isready -h postgres && break; sleep 2; done',
        'pg_isready -h postgres'],
    'script': steps_to_script(jobs['database']['steps'], job='database')}

# Every test job keeps its JUnit files, even when it fails, for the Tests tab and the release report.
REPORTS = {'when': 'always', 'expire_in': '30 days', 'paths': ['reports/'],
           'reports': {'junit': ['reports/node/*.xml', 'reports/deno/*.xml', 'reports/py/*.xml', 'reports/sql/*.xml']}}
for name in ['app', 'expo', 'functions', 'vision', 'ai', 'database']:
    gl[name]['artifacts'] = REPORTS
    gl[name]['script'].insert(0, 'mkdir -p reports/node reports/deno reports/py reports/sql')
for name in ['vision', 'ai']:
    gl[name]['before_script'] = ['pip install -q unittest-xml-reporting==3.2.0']

header = """# GitLab CI/CD for RationMart, ported from .github/workflows-disabled/ci.yml.
# Same jobs and checks, run side by side in one stage: the apps, the Expo apps, the edge functions,
# the vision service, the AI workshop and the database (every migration applied from scratch, then
# the SQL tests). Tests only, no deployment; only the Snowflake jobs use (protected) variables.
# The Expo job may fail without failing the pipeline: expo-doctor compares the apps' packages with the versions
# Expo's servers expect today for the SDK, which move with each SDK patch release (run `npx expo install --fix`).
# Snowflake jobs (dbt, the warehouse app) live in ci/snowflake.gitlab-ci.yml; the release report, the
# AI-assisted testing tools, qTest and Salesforce jobs live in ci/quality.gitlab-ci.yml. Both are included below.
# Generated by ci/convert_github_ci.py: edit the GitHub workflow or the converter, not this file.
# The end-to-end job needs the full Supabase stack in Docker and is not ported yet.
"""
class D(yaml.SafeDumper):
    def ignore_aliases(self, data): return True
def str_rep(d, s):
    return d.represent_scalar('tag:yaml.org,2002:str', s, style='|' if '\n' in s else None)
D.add_representer(str, str_rep)
open(sys.argv[2], 'w').write(header + yaml.dump(gl, Dumper=D, sort_keys=False, width=200, allow_unicode=True))
