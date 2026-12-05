// The candidate modules share entry.inc's byte decompressor as a global in the delivered bundle.
import {readFileSync} from 'node:fs';
import {runInThisContext} from 'node:vm';
const entry=readFileSync(new URL('../src/features/candidates/entry.inc',import.meta.url),'utf8');
globalThis.decompressCandidateBytes??=runInThisContext(entry.slice(0,entry.indexOf('@@include:'))+'\ndecompressCandidateBytes');
