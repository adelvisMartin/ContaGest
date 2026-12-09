import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fitnessWorkspaceSource, gymBackendSource } from '../qa/support/vertical-authority-sources.mjs';

const read=(path)=>fs.readFileSync(path,'utf8');

test('40/51 persists canonical workout sessions and sets',()=>{
  const migration=read('backend/prisma/migrations/20260923175500_gym_workout_execution_40_51/migration.sql');
  for(const token of ['GymWorkoutSession','GymWorkoutSet','in_progress','completed','skipped','routineExerciseId','loadKg','reps','rir','rpe','restSeconds']) assert.ok(migration.includes(token),token);
  assert.match(migration,/one_active_member_unique/);
  assert.match(migration,/session_exercise_set_unique/);
});

test('40/51 backend validates RIR RPE and completed versus skipped sets',()=>{
  const routes=gymBackendSource();
  for(const token of ['workoutSetSchema','workoutSessionSchema','RIR y RPE no son coherentes','Las series realizadas requieren repeticiones','completed','skipped']) assert.ok(routes.includes(token),token);
});

test('40/51 session start and set writes are tenant safe and serialized',()=>{
  const routes=gymBackendSource();
  for(const token of [
    "router.post('/gym/workout-sessions'",
    "router.post('/gym/workout-sessions/:id/sets'",
    "router.post('/gym/workout-sessions/:id/complete'",
    'pg_advisory_xact_lock',
    'FOR UPDATE OF s',
    'La rutina no pertenece al tenant activo.',
    'El ejercicio no pertenece a la rutina de esta sesión.',
    'La sesión ya está completada.'
  ]) assert.ok(routes.includes(token),token);
});

test('40/51 UI logs completed and skipped sets with a declarative rest timer',()=>{
  const page=fitnessWorkspaceSource();
  assert.equal((page.match(/<WorkoutSessionPanel/g)||[]).length,1);
  const panel=read('frontend/src/components/fitness/WorkoutSessionPanel.jsx');
  for(const token of ['Registrar serie','Omitir serie','Carga realizada','Reps realizadas','RIR','RPE','Descanso tras serie','Temporizador de descanso','Completar sesión']) assert.ok(panel.includes(token),token);
  assert.match(panel,/setInterval/);
  assert.match(panel,/clearInterval/);
  assert.doesNotMatch(panel,/querySelector|addEventListener|innerHTML|document\./);
});

test('40/51 exposes canonical frontend service methods',()=>{
  const service=read('frontend/src/services/verticalService.js');
  for(const token of ['workoutSessions','startWorkoutSession','recordWorkoutSet','completeWorkoutSession']) assert.ok(service.includes(token),token);
});

test('40/51 execution remains separate from the implemented 41/51 performance authority',()=>{
  const routes=gymBackendSource();
  const start=routes.indexOf("router.get('/gym/workout-sessions'");
  const end=routes.indexOf("router.get('/gym/performance'",start);
  const routines=routes.indexOf("router.get('/gym/routines'",end);
  assert.ok(start>=0&&end>start&&routines>end,'execution and performance route boundaries must exist');
  const block=routes.slice(start,end);
  assert.doesNotMatch(block,/personalRecord|estimated1RM|e1RM|adherence|volumeBy|performanceChart/);
  for(const route of ["router.post('/gym/workout-sessions/:id/sets'","router.post('/gym/workout-sessions/:id/complete'"])
    assert.ok(block.includes(route),'execution route must remain within the protected boundary');
  assert.match(routes.slice(end,routines),/gymHistoricalSetAdherence/,'historical analytics must have its own authority');
  const audit=read('scripts/erp-ui-wave-a-audit-v251.mjs');
  for(const token of ['GymWorkoutSession','WorkoutSessionPanel','workout execution 40']) assert.ok(audit.includes(token),token);
});
