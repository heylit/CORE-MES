import type { ReactNode } from 'react';
import { useEmirKisa } from '../ortak/emir-no.ts';
import './kisa-no.css';

// 4233 D1: dar yerde emir ve sipariş no ayırt eden parçalarını kaybetmez. Tek kısaltmanın (çakışan uzar) ilk ve son parçası hep görünür;
// yer yetmezse önce ortak ön ek, sonra aradaki parçalar "…" ile kısalır (3618: ortadan kısalt, kuyruğu koru). tam: yer varsa ön ek de yazılır.
export function KisaNo({ no, tam = false }: { no: string; tam?: boolean }): ReactNode {
  const kisa = useEmirKisa()(no);
  const kuyruk = kisa.startsWith('…') ? kisa.slice(1) : kisa;
  const bas = tam ? no.slice(0, no.length - kuyruk.length) : kisa.startsWith('…') ? '…' : '';
  const p = kuyruk.split('-'), son = p.at(-1) ?? kuyruk;
  const ilk = p.length > 2 ? `${p[0] ?? ''}-` : '', orta = p.length > 2 ? `${p.slice(1, -1).join('-')}-` : p.length === 2 ? `${p[0] ?? ''}-` : '';
  return (
    <span className="tc-kno">
      {bas && <span data-kno="bas">{bas}</span>}{ilk && <span data-kno="tut">{ilk}</span>}{orta && <span data-kno="orta">{orta}</span>}<span data-kno="tut">{son}</span>
    </span>
  );
}
