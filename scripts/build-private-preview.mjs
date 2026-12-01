import {cpSync,existsSync,mkdirSync,rmSync} from 'node:fs';
import path from 'node:path';
const root=process.cwd(),output=path.join(root,'dist');
rmSync(output,{recursive:true,force:true});mkdirSync(output,{recursive:true});
for(const name of ['index.html','walkabout.html','village.html','src','styles','assets','data'])cpSync(path.join(root,name),path.join(output,name),{recursive:true});
const phaser=path.join(root,'node_modules','phaser');
mkdirSync(path.join(output,'vendor'),{recursive:true});
cpSync(path.join(phaser,'dist','phaser.min.js'),path.join(output,'vendor','phaser.min.js'));
cpSync(path.join(phaser,'LICENSE.md'),path.join(output,'vendor','phaser-LICENSE.md'));
// A private Site may retain the first explorer for side-by-side review.
if(existsSync(path.join(root,'explorer')))cpSync(path.join(root,'explorer'),path.join(output,'explorer'),{recursive:true});
console.log('Static management game prepared in dist/.');
