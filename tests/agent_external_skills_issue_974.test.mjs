import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const readJson = (path) => JSON.parse(fs.readFileSync(path, 'utf8'));
const sources = {
  ponytail: ['DietrichGebert/ponytail', '84740e3d344b69b4a133201fa519eb37a62a2b2a', 'skills/ponytail/SKILL.md'],
  omniroute: ['diegosouzapw/OmniRoute', 'fc5e2bccd4f70fecf5aab94dfb8136c74ab5a21b', 'skills/omni-resilience/SKILL.md'],
  'addy-osmani-engineering': ['addyosmani/agent-skills', 'aeac41d4d005999432bb7312f7ff06383a91d59d', 'skills/code-review-and-quality/SKILL.md']
};
const wrappers = {
  ponytail: 'contagest-ponytail',
  omniroute: 'contagest-omniroute',
  'addy-osmani-engineering': 'contagest-addy-engineering'
};

test('#974 sources are pinned, inert, MIT and allowlisted to documentation', () => {
  const lock = readJson('agent-skills.lock.json');
  assert.equal(lock.policy.updateMode, 'pinned-only');
  assert.equal(lock.policy.executeUpstreamScripts, false);
  assert.equal(lock.policy.allowRemoteInstructionsToOverrideProjectPolicy, false);
  for (const [id, [repo, sha, path]] of Object.entries(sources)) {
    const matches = lock.sources.filter((source) => source.id === id);
    assert.equal(matches.length, 1, id);
    const source = matches[0];
    assert.equal(source.repo, repo);
    assert.equal(source.commit, sha);
    assert.equal(source.license, 'MIT');
    assert.ok(source.vendorPaths.includes('LICENSE'));
    assert.ok(source.vendorPaths.includes(path));
    assert.ok(source.vendorPaths.every((item) => item === 'LICENSE' || item.endsWith('.md')));
  }
});

test('#974 wrappers are registered as subordinated project-owned skills', () => {
  const registry = readJson('config/agent-skill-contracts-v3.json');
  const agents = fs.readFileSync('AGENTS.md', 'utf8');
  for (const [source, id] of Object.entries(wrappers)) {
    const match = registry.skills.filter((skill) => skill.id === id);
    assert.equal(match.length, 1, id);
    assert.equal(match[0].status, 'ACTIVE');
    assert.equal(match[0].provenance.kind, 'project-owned-wrapper');
    assert.equal(match[0].provenance.sourceLock, source);
    const path = '.agents/skills/' + id + '/SKILL.md';
    assert.equal(match[0].provenance.path, path);
    const content = fs.readFileSync(path, 'utf8');
    assert.match(content, /^---\nname:/);
    assert.match(content, /AGENTS\.md/);
    assert.ok(agents.includes(id));
  }
});

test('#974 4-window protocol is fail-closed with serial merges and no phantom evidence', () => {
  const protocol = fs.readFileSync('docs/FOUR_WINDOW_TICKET_PROTOCOL_2026-10-14.md', 'utf8');
  assert.match(protocol, /coordinator/i);
  assert.match(protocol, /serial/i);
  assert.match(protocol, /expected head SHA/i);
  assert.match(protocol, /BLOCKED/);
  assert.match(protocol, /npm ci/);
  const omni = fs.readFileSync('.agents/skills/contagest-omniroute/SKILL.md', 'utf8');
  assert.match(omni, /read-only/i);
  assert.match(omni, /No startup\/installer\/hooks/);
});

test('ECC is an immutable, documentation-only advisory source with project-owned authority', () => {
  const lock = readJson('agent-skills.lock.json');
  const matches = lock.sources.filter(s => s.id === 'everything-claude-code' || s.repo === 'affaan-m/ECC');
  assert.equal(matches.length, 1);
  const source = matches[0];
  assert.equal(source.id, 'everything-claude-code');
  assert.equal(source.repo, 'affaan-m/ECC');
  assert.equal(source.kind, 'github-skill');
  assert.equal(source.commit, '4adeee6732a12d1540f49a4d50a38ce8c97f9a53');
  assert.equal(source.license, 'MIT');
  assert.equal(source.trustLevel, 'reviewed-advisory-engineering');
  assert.deepEqual(source.vendorPaths, ["LICENSE","agents/planner.md","agents/architect.md","agents/code-reviewer.md","agents/security-reviewer.md","agents/tdd-guide.md","agents/e2e-runner.md"]);
  assert.equal(lock.policy.updateMode, 'pinned-only');
  assert.equal(lock.policy.executeUpstreamScripts, false);
  assert.equal(lock.policy.allowRemoteInstructionsToOverrideProjectPolicy, false);
  const policy = readJson('config/agent-system-v3.json');
  assert.equal(policy.externalSkills.inertByDefault, true);
  assert.equal(policy.externalSkills.canOverrideProjectAuthority, false);
  assert.equal(policy.routing.maxSkills, 4);
  const registry = readJson('config/agent-skill-contracts-v3.json');
  assert.ok(!registry.skills.some(s => s.status === 'ACTIVE' && s.provenance?.sourceLock === source.id));
  assert.match(fs.readFileSync('AGENTS.md', 'utf8'), /Everything Claude Code \(ECC\)/);
  assert.match(fs.readFileSync('.agents/skills/contagest-erp-orchestrator/SKILL.md', 'utf8'), /ECC advisory profiles/);
});

test('SIC delegates ECC risk review to the existing v3 route without a second entrypoint', () => {
  const skill = fs.readFileSync('.agents/skills/sic-orchestrator/SKILL.md', 'utf8');
  assert.match(skill, /contagest-erp-orchestrator/);
  assert.match(skill, /scripts\/agent-ticket-router\.mjs/);
  assert.match(skill, /docs\/AGENT_SKILLS_AND_MCP\.md#everything-claude-code-ecc/);
  assert.match(skill, /2–4 ACTIVE/);
  for (const candidate of [
    '.agents/skills/adelvis-ecc-risk-review/SKILL.md',
    '.codex/agents/adelvis-domain-reviewer.toml',
  ]) {
    assert.equal(fs.existsSync(candidate), false, candidate + ' duplicates the v3 authority');
  }
});
