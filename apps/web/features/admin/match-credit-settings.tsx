'use client';

import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form';
import { useApi } from '@/lib/use-api';
import { post } from '@/lib/api';
import type { DesktopLicenseStatus } from '@/lib/licensing';

type Balance = { grantId: string; quantity: number; remaining: number; expiresAt: string | null };

export function MatchCreditSettings({ canImport }: { canImport: boolean }) {
  const { data: license } = useApi<DesktopLicenseStatus>('/api/v1/licensing/status');
  const { data: balances, refresh } = useApi<Balance[]>(license?.required ? '/api/v1/licensing/match-credits' : null);
  const [token, setToken] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  if (!license?.required) return null;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const result = await post<Balance>('/api/v1/licensing/match-credits/import', { token: token.trim() });
      setToken(''); setMessage(`${result.quantity} crédits ajoutés.`); await refresh();
    } catch (error) { setMessage((error as Error).message); } finally { setBusy(false); }
  };
  return <Card><CardHeader><CardTitle>Matchs supplémentaires</CardTitle></CardHeader><CardContent className="space-y-4">
    <p className="text-sm text-muted">Solde valide : <strong className="text-white">{balances ? balances.reduce((sum, grant) => sum + grant.remaining, 0) : '…'}</strong> matchs. Les crédits sont utilisés après le quota mensuel, avec une licence active.</p>
    {balances?.map(grant => <p className="text-xs text-muted" key={grant.grantId}>{grant.remaining} / {grant.quantity} · {grant.expiresAt ? `expire le ${new Date(grant.expiresAt).toLocaleDateString('fr-FR', { timeZone: 'UTC' })} UTC` : 'sans expiration'}</p>)}
    {canImport && <form className="space-y-3" onSubmit={submit}><label className="block text-xs text-muted">Crédit signé reçu après confirmation du paiement<Textarea className="mt-2 min-h-24 break-all font-mono" value={token} onChange={event => setToken(event.target.value)} maxLength={16384} placeholder="tkdc1.…" /></label><Button type="submit" disabled={busy || !token.trim() || license.status !== 'ACTIVE'}>{busy ? 'Importation…' : 'Importer les crédits'}</Button></form>}
    <p role="status" className="text-xs text-muted">{message}</p>
  </CardContent></Card>;
}
