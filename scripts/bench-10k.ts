import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { GymDatabase } from '../src/db/client';
import { MembersService } from '../src/application/members/members-service';
import { AttendanceService } from '../src/application/attendance/attendance-service';
import { DashboardService } from '../src/application/dashboard/dashboard-service';
import { ServiceRuntime } from '../src/application/context';
import { SYSTEM_ACTOR } from '../src/security/rbac';

const COUNT = Number(process.env['GYM_BENCH_MEMBERS'] ?? 10_000);
const SAMPLES = Number(process.env['GYM_BENCH_SAMPLES'] ?? 40);
if (!Number.isInteger(COUNT) || COUNT < 100 || COUNT > 100_000) throw new Error('GYM_BENCH_MEMBERS must be an integer from 100 to 100000.');
if (!Number.isInteger(SAMPLES) || SAMPLES < 10 || SAMPLES > 500) throw new Error('GYM_BENCH_SAMPLES must be an integer from 10 to 500.');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gymora-bench-10k-'));
const configuredDataDir = process.env['GYM_DATA_DIR'] ? path.resolve(process.env['GYM_DATA_DIR']) : null;
if (configuredDataDir && tempRoot.startsWith(configuredDataDir + path.sep)) {
  fs.rmSync(tempRoot, { recursive: true, force: true });
  throw new Error('Refusing to run benchmark inside GYM_DATA_DIR.');
}
const db = new GymDatabase({ dbPath: path.join(tempRoot, 'synthetic.sqlite'), migrationsDir: path.resolve('migrations'), appVersion: 'benchmark' });
const runtime = new ServiceRuntime(db, { now: () => new Date('2026-12-10T12:00:00.000Z') });
const actor = SYSTEM_ACTOR;
const members = new MembersService(runtime);
const attendance = new AttendanceService(runtime);
const dashboard = new DashboardService(db);

type Measurement = { name: string; samplesMs: number[]; limitMs: number };
const measurements: Measurement[] = [];
function measure(name: string, limitMs: number, task: (iteration: number) => unknown): void {
  // One warm-up is intentionally excluded from the sample set.
  task(-1);
  const samplesMs: number[] = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    const start = performance.now();
    task(i);
    samplesMs.push(performance.now() - start);
  }
  measurements.push({ name, samplesMs, limitMs });
}
function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? 0;
}

try {
  const now = '2026-12-10T12:00:00.000Z';
  const planId = randomUUID();
  db.raw.prepare(`INSERT INTO membership_plans (id,code,name,kind,duration_days,price_minor,currency_code)
    VALUES (?,?,?,'monthly',30,0,'EGP')`).run(planId, 'BENCH-10K', 'Benchmark plan');

  const insertMember = db.raw.prepare(`INSERT INTO members
    (id,member_no,full_name,search_norm,phone,phone_norm,join_date,status,barcode,qr_code,created_at,updated_at)
    VALUES (?,?,?,?,?,?,'2026-01-01','active',?,?,?,?)`);
  const insertMembership = db.raw.prepare(`INSERT INTO memberships
    (id,membership_no,member_id,plan_id,start_date,end_date,base_end_date,lifecycle,created_at,updated_at)
    VALUES (?,?,?,?,?,'2027-01-01','2027-01-01','active',?,?)`);
  const anchorIds: string[] = [];
  db.tx(() => {
    for (let i = 1; i <= COUNT; i += 1) {
      const id = randomUUID();
      const memberNo = `BM-${String(i).padStart(6, '0')}`;
      const name = `Synthetic member ${String(i).padStart(6, '0')}`;
      const phone = `010${String(i).padStart(8, '0')}`;
      const createdAt = now;
      insertMember.run(id, memberNo, name, name.toLowerCase(), phone, phone.replace(/\D/g, ''), `BB-${String(i).padStart(6, '0')}`, `BQ-${String(i).padStart(6, '0')}`, createdAt, createdAt);
      insertMembership.run(randomUUID(), `BS-${String(i).padStart(6, '0')}`, id, planId, '2026-12-01', createdAt, createdAt);
      if (i % Math.max(1, Math.floor(COUNT / 20)) === 0) anchorIds.push(id);
    }
  });
  db.raw.exec('PRAGMA optimize;');

  measure('members.list (normalized prefix search, page of 50)', 1_000, () => members.list(actor, { query: 'synthetic member 009', limit: 50 }));
  measure('members.profile (member + subscription + activity aggregates)', 1_000, (i) => members.profile(actor, anchorIds[Math.abs(i) % anchorIds.length]!, { attendanceLimit: 20 }));
  measure('attendance.checkIn + checkOut (real application services)', 1_000, (i) => {
    const memberIndex = Math.abs(i) % anchorIds.length;
    const memberNo = `BM-${String(Math.min(COUNT, Math.floor((memberIndex * COUNT) / anchorIds.length) + 1)).padStart(6, '0')}`;
    const result = attendance.checkIn(actor, { lookup: memberNo, method: 'member_no' });
    if (result.allowed) attendance.checkOut(actor, { attendanceId: result.entry.id });
  });
  measure('dashboard summary + 20-customer roster', 2_000, () => dashboard.getSummary({ fromDate: '2026-12-01', toDate: '2026-12-10', today: '2026-12-10' }, { includeMemberRoster: true, includeFinancials: true }));

  const report = {
    ok: true,
    synthetic: true,
    persistentUserDataTouched: false,
    members: COUNT,
    samplesPerScenario: SAMPLES,
    runtime: { node: process.version, platform: `${process.platform}-${process.arch}`, sqlite: db.stats().sqliteVersion },
    databaseBytes: fs.statSync(path.join(tempRoot, 'synthetic.sqlite')).size,
    scenarios: measurements.map((item) => {
      const p50 = percentile(item.samplesMs, 0.50);
      const p95 = percentile(item.samplesMs, 0.95);
      return { name: item.name, p50Ms: Number(p50.toFixed(2)), p95Ms: Number(p95.toFixed(2)), targetP95Ms: item.limitMs, passed: p95 < item.limitMs };
    }),
  };
  report.ok = report.scenarios.every((scenario) => scenario.passed);
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
} finally {
  db.close();
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
