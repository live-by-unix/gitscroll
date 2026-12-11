import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { RepoCard } from '../components/RepoCard';
import { Comments } from '../components/Comments';
import { api } from '../api';
import type { Repo } from '../types';
import { ExternalLink, Loader2, AlertTriangle } from 'lucide-react';

interface DetailResponse {
  repo: Repo;
  counts: { likes: number; dislikes: number; saves: number; comments: number };
}

export function RepoPage() {
  const { owner = '', name = '' } = useParams();
  const [data, setData] = useState<DetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    setError(null);
    api<DetailResponse>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load repository'))
      .finally(() => setLoading(false));
  }, [owner, name]);

  if (loading) {
    return <div className="state"><Loader2 size={28} className="spin" /><p>Loading repository…</p></div>;
  }
  if (error || !data) {
    return (
      <div className="state state--error">
        <AlertTriangle size={36} />
        <h1 className="page__title">Repository unavailable</h1>
        <p>{error ?? 'This repository could not be found.'}</p>
      </div>
    );
  }

  const repo = data.repo;
  return (
    <div className="page page--repo">
      <RepoCard repo={{ ...repo, readme: repo.readme }} variant="detail" />
      <div className="repo-links">
        <a href={repo.html_url} target="_blank" rel="noopener noreferrer" className="btn btn--ghost btn--sm">
          <ExternalLink size={14} /> View on GitHub
        </a>
        {repo.homepage && (
          <a href={repo.homepage} target="_blank" rel="noopener noreferrer" className="btn btn--ghost btn--sm">
            Homepage
          </a>
        )}
      </div>
      <Comments repoKey={repo.repo_key} owner={repo.owner} name={repo.name} />
    </div>
  );
}
