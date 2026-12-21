'use client';

import { useState } from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { api } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { createClientUuid } from '@/lib/uuid';

type Result = { orderId: string; quantity: number; priceMad: number; expiresAt: string | null; token: string; duplicate: boolean };
export function MatchCreditIssuer() {
  const { data: history, refresh } = useApi<Array<{orderId:string;clientName:string;deviceCode:string;quantity:number;issuedAt:string}>>('/api/v1/admin/match-credit-orders');
  const [clientName, setClientName] = useState(''); const [deviceCode, setDeviceCode] = useState('');
  const [pack, setPack] = useState('100'); const [reference, setReference] = useState(''); const [confirmed, setConfirmed] = useState(false);
  const [key, setKey] = useState(() => createClientUuid()); const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try { const response = await api<Result>('/api/v1/admin/match-credit-orders', { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify({ clientName, deviceCode, pack, paymentReference: reference, paymentConfirmed: confirmed }) }); setResult(response); await refresh(); }
    catch (reason) { setError((reason as Error).message); } finally { setBusy(false); }
  };
  const reset = () => { setClientName(''); setDeviceCode(''); setPack('100'); setReference(''); setConfirmed(false); setResult(null); setError(''); setKey(createClientUuid()); };
  return <Card><CardHeader><CardTitle>Crédits de matchs · paiement manuel</CardTitle></CardHeader><CardContent>
    <p className="mb-4 text-xs leading-5 text-muted">Confirmez la réception réelle du paiement. Le crédit est signé pour le PC indiqué et ne comporte aucune date d’expiration. Aucun paiement n’est prélevé ici.</p>
    {!result ? <form className="space-y-4" onSubmit={submit}>
      <Field label="Client"><Input required minLength={2} maxLength={180} value={clientName} onChange={e => setClientName(e.target.value)} /></Field>
      <Field label="Code d’installation"><Input required value={deviceCode} onChange={e => setDeviceCode(e.target.value.toUpperCase())} placeholder="TKD-XXXX-XXXX-XXXX-XXXX-XXXX" /></Field>
      <Field label="Pack"><Select value={pack} onChange={e => setPack(e.target.value)}><option value="100">+100 matchs · 39 MAD</option><option value="250">+250 matchs · 79 MAD</option><option value="500">+500 matchs · 129 MAD</option></Select></Field>
      <Field label="Référence de paiement vérifié"><Input required maxLength={180} value={reference} onChange={e => setReference(e.target.value)} /></Field>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} required />Je confirme avoir reçu le paiement.</label>
      <p className="text-xs text-muted">Si l’envoi échoue, réessayez sans modifier les informations dans cette page. Après rechargement, vérifiez les commandes récentes avant de créer une nouvelle commande. Une même référence ne peut pas émettre deux fois le même pack pour le même PC.</p>
      <Button disabled={busy || !confirmed} type="submit">{busy ? 'Génération…' : 'Confirmer et générer'}</Button>
    </form> : <div className="space-y-3"><p className="text-sm">{result.quantity} matchs · {result.priceMad} MAD · {result.expiresAt ? `expire le ${new Date(result.expiresAt).toLocaleDateString('fr-FR', { timeZone: 'UTC' })} UTC` : 'sans expiration'}</p><p className="text-xs text-muted">Copiez ce crédit au client par un canal sûr. Il est lié au code d’installation indiqué.</p><Textarea readOnly value={result.token} className="min-h-28 break-all font-mono text-xs" /><Button type="button" onClick={() => void navigator.clipboard.writeText(result.token)}>Copier le crédit</Button><Button type="button" variant="secondary" onClick={reset}>Nouvelle commande</Button></div>}
    {error && <p role="alert" className="mt-3 text-xs text-red-300">{error}</p>}
    {history && history.length > 0 && <div className="mt-6 border-t border-line pt-4"><h3 className="text-sm font-semibold">Commandes récentes</h3><p className="mt-1 text-xs text-muted">Récupérez un crédit déjà émis sans créer une deuxième commande.</p>{history.map(order => <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs" key={order.orderId}><span>{order.clientName} · {order.quantity} matchs · {order.deviceCode}</span><Button type="button" size="sm" variant="secondary" onClick={() => { void api<Result>(`/api/v1/admin/match-credit-orders/${order.orderId}`).then(setResult).catch(reason => setError((reason as Error).message)); }}>Récupérer</Button></div>)}</div>}
  </CardContent></Card>;
}
