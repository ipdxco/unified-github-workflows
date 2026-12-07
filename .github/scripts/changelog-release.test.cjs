const assert = require('node:assert/strict');
const release = require('./changelog-release.js');
const changelog = '## Unreleased\n\n## [1.0.46] - 2026-12-07\n### Fixed\n- preserve release tags\n\n## [1.0.45] - 2026-09-16\n- previous notes\n';
async function scenario({eventName='pull_request', releases=[], existingAliases=false, content=changelog} = {}) {
  const calls = [], outputs = {};
  const context = {eventName, repo:{owner:'ipdxco',repo:'unified-github-workflows'}, sha:'merge-sha', payload:{pull_request:{head:{repo:{full_name:'ipdxco/unified-github-workflows'},sha:'head-sha'},base:{ref:'main'}}}};
  const github = {paginate:async()=>releases,rest:{repos:{
    getContent:async opts=>{calls.push(['content',opts]); return {data:{content:Buffer.from(content).toString('base64')}}},
    listReleases:()=>{},
    createRelease:async opts=>{calls.push(['create',opts]);return {data:{...opts, html_url:'release-url'}}},
    updateRelease:async opts=>{calls.push(['update',opts]);return {data:{...opts, html_url:'release-url'}}},
  },git:{
    listMatchingRefs:async opts=>({data:existingAliases?[{ref:`refs/${opts.ref}`}]:[]}),
    updateRef:async opts=>calls.push(['updateRef',opts]),
    createRef:async opts=>calls.push(['createRef',opts]),
  }}};
  await release({github,context,core:{info:()=>{},setOutput:(k,v)=>outputs[k]=v}});
  return {calls,outputs};
}
(async()=>{
  let r = await scenario();
  assert.equal(r.outputs.tag,'v1.0.46');
  assert.equal(r.calls.find(([k])=>k==='create')[1].draft,true);
  assert.equal(r.calls.find(([k])=>k==='content')[1].ref,'head-sha');
  assert(!r.calls.some(([k])=>k.endsWith('Ref')));
  for (const tag_name of ['v1.0.46','untagged-stale']) {
    r=await scenario({releases:[{id:123,tag_name,name:'v1.0.46',draft:true}]});
    const update=r.calls.find(([k])=>k==='update')[1];
    assert.equal(update.tag_name,'v1.0.46');
    assert.equal(update.release_id,123);
    assert(update.body.includes('preserve release tags'));
    assert(!update.body.includes('## [1.0.45]'));
  }
  r=await scenario({eventName:'push',releases:[{id:123,tag_name:'v1.0.46',draft:true}],existingAliases:true});
  const update=r.calls.find(([k])=>k==='update')[1];
  assert.equal(update.draft,false);
  assert.equal(update.target_commitish,'merge-sha');
  assert.deepEqual(r.calls.filter(([k])=>k==='updateRef').map(([,v])=>v.ref),['tags/v1.0','tags/v1']);
  r=await scenario({eventName:'push',content:'## [2.3.4-rc.1+build.2] - 2026-12-07\n### Fixed\n- fix\n'});
  assert.equal(r.calls.find(([k])=>k==='create')[1].prerelease,true);
  assert.equal(r.outputs.tags,'v2.3-rc.1+build.2,v2-rc.1+build.2,v2.3.4-rc.1+build.2');
  r=await scenario({releases:[{tag_name:'v1.0.46',published_at:'2026-12-07'}]});
  assert.equal(r.calls.length,1);
  r=await scenario({content:'## Unreleased\n'});
  assert.equal(r.calls.length,1);
  console.log('Passed: draft creation, draft updates, stale draft recovery, publication, version aliases, prerelease suffixes, published reruns, missing release.');
})().catch(err=>{console.error(err);process.exit(1)});
