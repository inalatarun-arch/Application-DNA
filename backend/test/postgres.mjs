/** Starts a private Postgres in a temporary folder, reachable only through a socket there. */
import { execFile, execFileSync, spawn } from 'node:child_process';
import { chmodSync, chownSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

function findBin() {
  const root = '/usr/lib/postgresql';
  if (!existsSync(root)) return null;
  const v = readdirSync(root).filter((x) => existsSync(join(root, x, 'bin/initdb'))).sort((a, b) => Number(b) - Number(a))[0];
  return v ? join(root, v, 'bin') : null;
}

export async function startPostgres() {
  const bin = findBin();
  if (!bin) return null;
  const dir = mkdtempSync(join(tmpdir(), 'dna-pg-'));
  // Postgres refuses to run as root, which is what containers usually are.
  let ids = {};
  if (process.getuid?.() === 0) {
    const [uid, gid] = ['-u', '-g'].map((f) => Number(execFileSync('id', [f, 'postgres'])));
    chownSync(dir, uid, gid);
    ids = { uid, gid };
  }
  chmodSync(dir, 0o755);
  const data = join(dir, 'data');
  await run(join(bin, 'initdb'), ['-D', data, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-sync'], { ...ids, cwd: dir });
  const server = spawn(join(bin, 'postgres'), ['-D', data, '-k', dir, '-c', 'listen_addresses=', '-c', 'fsync=off'], { ...ids, cwd: dir, stdio: 'ignore' });
  const psql = async (sql) => {
    const p = run(join(bin, 'psql'), ['-h', dir, '-U', 'postgres', '-d', 'postgres', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-f', '-'], { maxBuffer: 64e6 });
    p.child.stdin.end(sql);
    return (await p.catch((e) => { throw new Error(e.stderr || e.message); })).stdout.trim();
  };
  for (let i = 0; ; i++) {
    try { await psql('select 1'); break; } catch (e) { if (i > 100) throw e; await new Promise((r) => setTimeout(r, 100)); }
  }
  const file = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
  await psql(file('./auth-stub.sql'));
  const schema = () => psql(`set client_min_messages = warning;\n${file('../schema.sql')}`);
  await schema();
  return {
    admin: psql,
    schema,
    /** Runs one statement the way Supabase does: as a limited role, with the caller's id in the session. */
    query: (sql, { sub = '', role = 'authenticated' } = {}) => psql(`begin; set local role ${role}; set local "request.jwt.sub" = '${sub}'; ${sql}; commit;`),
    stop: async () => {
      server.kill('SIGINT');
      await new Promise((r) => server.once('exit', r));
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
