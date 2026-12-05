'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const skills = require('../extensions/yana-agent/features/skills');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yana-skills-'));
function add(base, id, body) {
	fs.mkdirSync(path.join(root, base, id), { recursive: true });
	fs.writeFileSync(path.join(root, base, id, 'SKILL.md'), body);
}
add('project/core/skills', 'review', '---\ndescription: "Review code"\n---\nproject steps');
add('home/.claude/skills', 'review', 'user steps');
add('home/.claude/skills', 'long', '---\ndescription: >\n  Folded line\n---\n' + 'x'.repeat(65536));
const project = path.join(root, 'project');
const home = path.join(root, 'home');

const found = skills.list(project, home);
assert.deepStrictEqual(found.map(s => [s.id, s.description]), [['long', 'Folded line'], ['review', 'Review code']]);
assert.match(skills.instructionsFor('/review this', project, home), /project steps/);
assert.ok(skills.instructionsFor('/long', project, home).length < skills.MAX_SKILL_CHARS + 200);
for (const message of ['', null, 'review', '/', '/missing', '/../review', '/re\u0000view']) {
	assert.strictEqual(skills.instructionsFor(message, project, home), '', String(message));
}
assert.deepStrictEqual(skills.list(undefined, path.join(root, 'nowhere')), []);
fs.rmSync(root, { recursive: true, force: true });
console.log('skills: PASS');
