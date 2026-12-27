'use strict';
// Checks <zip>.sig the way an installed Yana Studio will: node check-studio-signature.cjs <zip>
const fs = require('node:fs');
const path = require('node:path');
const { sha256OfFile } = require('../../yana-ide/extensions/yana-agent/features/win-update.js');
const { verifySignature } = require('../../yana-ide/extensions/yana-agent/features/mac-update.js');

(async () => {
	const zip = process.argv[2];
	const ok = verifySignature({ name: path.basename(zip), sha256: await sha256OfFile(zip), signatureBase64: fs.readFileSync(`${zip}.sig`, 'utf8') });
	console.log(ok ? 'update signature ok' : 'THE UPDATE SIGNATURE DOES NOT MATCH THE KEY IN YANA STUDIO');
	process.exit(ok ? 0 : 1);
})();
