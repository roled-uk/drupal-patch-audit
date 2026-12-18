import { readFile } from 'node:fs/promises';
import { readProject } from './input.js';
import { auditPatches } from './audit.js';
import { formatReport } from './report.js';

const help = `Usage: drupal-patch-audit [path] [options]

Audit Composer patches in a project directory or composer.json.
The path defaults to the current directory.

Options:
  --json                 Print a JSON report
  --markdown             Print a Markdown table
  --fail-on <class>      fixed, closed, any or none (default: none)
  --concurrency <n>      Simultaneous issue lookups (default: 4)
  --timeout <ms>         Timeout per issue, including migration (default: 20000)
  --help                 Show this help
  --version              Show the version

Exit codes: 0 success, 1 fail-on threshold met, 2 usage or input error.
`;

function parseArgs(args) {
  const options = { format: 'text', failOn: 'none', concurrency: 4, timeout: 20000 };
  let positional = false;
  let literal = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (!literal && arg === '--') { literal = true; continue; }
    if (!literal && ['--help', '--version'].includes(arg)) {
      options[arg.slice(2)] = true;
    } else if (!literal && ['--json', '--markdown'].includes(arg)) {
      if (options.format !== 'text') throw new Error('Choose only one output format.');
      options.format = arg.slice(2);
    } else if (!literal && ['--fail-on', '--concurrency', '--timeout'].includes(arg)) {
      const value = args[++index];
      if (value === undefined) throw new Error(`Missing value for ${arg}.`);
      if (arg === '--fail-on') {
        if (!['fixed', 'closed', 'any', 'none'].includes(value)) throw new Error('Invalid --fail-on class.');
        options.failOn = value;
      } else {
        const number = Number(value);
        const maximum = arg === '--timeout' ? 2147483647 : Number.MAX_SAFE_INTEGER;
        if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1 || number > maximum) {
          throw new Error(`${arg} must be a positive integer${arg === '--timeout' ? ' at most 2147483647' : ''}.`);
        }
        options[arg.slice(2)] = number;
      }
    } else if (!literal && arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}.`);
    } else {
      if (positional) throw new Error('Provide only one project path.');
      options.path = arg;
      positional = true;
    }
  }
  return options;
}

export async function runCli(args, {
  stdout = process.stdout, stderr = process.stderr, cwd = process.cwd(), ...lookupOptions
} = {}) {
  try {
    const options = parseArgs(args);
    if (options.help) { stdout.write(help); return 0; }
    if (options.version) {
      const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
      stdout.write(`${pkg.version}\n`);
      return 0;
    }
    const { patches, locked } = await readProject(options.path, cwd);
    const report = await auditPatches(patches, locked, { ...lookupOptions, concurrency: options.concurrency, timeout: options.timeout });
    stdout.write(formatReport(report, options.format));
    const failed = options.failOn === 'any' ? report.summary.fixed + report.summary.closed
      : options.failOn === 'none' ? 0 : report.summary[options.failOn];
    return failed > 0 ? 1 : 0;
  } catch (error) {
    stderr.write(`Error: ${error.message}\n`);
    return 2;
  }
}
