module.exports = async ({ github, context, core }) => {
  const isPullRequest = context.eventName === 'pull_request';
  const source = isPullRequest ? context.payload.pull_request.head : undefined;
  const [owner, repo] = source
    ? source.repo.full_name.split('/')
    : [context.repo.owner, context.repo.repo];
  const { data: file } = await github.rest.repos.getContent({
    owner,
    repo,
    path: 'CHANGELOG.md',
    ref: source ? source.sha : context.sha,
  });
  const changelog = Buffer.from(file.content, 'base64').toString();
  const header = /^## \[((0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?)\] - \d{4}-\d{2}-\d{2}$/m;
  const match = header.exec(changelog);
  if (!match) {
    core.info('No release found');
    return;
  }
  const [, version, major, minor, , prerelease, metadata] = match;
  const tag = `v${version}`;
  const body = changelog.slice(match.index + match[0].length).split(/^## /m)[0].trim();
  const releases = await github.paginate(github.rest.repos.listReleases, context.repo);
  const existing = releases.find(release => release.tag_name === tag)
    || releases.find(release => release.draft && release.name === tag);
  if (existing && existing.published_at) {
    core.info('Release is already published');
    return;
  }
  const options = {
    ...context.repo,
    tag_name: tag,
    target_commitish: isPullRequest ? context.payload.pull_request.base.ref : context.sha,
    name: tag,
    body,
    draft: isPullRequest,
    prerelease: prerelease !== undefined,
  };
  const { data: release } = existing
    ? await github.rest.repos.updateRelease({ ...options, release_id: existing.id })
    : await github.rest.repos.createRelease(options);

  const tags = [];
  if (!release.draft) {
    const suffix = `${prerelease ? `-${prerelease}` : ''}${metadata ? `+${metadata}` : ''}`;
    tags.push(`v${major}.${minor}${suffix}`, `v${major}${suffix}`);
    for (const alias of tags) {
      const { data: refs } = await github.rest.git.listMatchingRefs({
        ...context.repo,
        ref: `tags/${alias}`,
      });
      if (refs.some(ref => ref.ref === `refs/tags/${alias}`)) {
        await github.rest.git.updateRef({
          ...context.repo,
          ref: `tags/${alias}`,
          sha: context.sha,
          force: true,
        });
      } else {
        await github.rest.git.createRef({
          ...context.repo,
          ref: `refs/tags/${alias}`,
          sha: context.sha,
        });
      }
    }
  }
  tags.push(tag);
  core.setOutput('url', release.html_url);
  core.setOutput('tag', tag);
  core.setOutput('tags', tags.join(','));
  core.setOutput('body', body);
};
