import type { EntegrasyonGunlukSatiri } from '#paylasilan/sozlesme/entegrasyon.ts';
import { zamanMetni } from '../veri/zaman-metni.ts';
import './gunluk-ayrintisi.css';

// 4092: günlük satırının ayrıntı hücresi. Art arda aynı bağlantı hatası sunucuda tek satıra toplanır; satır deneme ve belge sayısını, ilk denemeyi
// gösterir, açılınca belgeler listelenir. Toplanmamış satır bugünkü gibi sayı ve iletidir.
export function GunlukAyrintisi({ satir }: { satir: Pick<EntegrasyonGunlukSatiri, 'sayi' | 'ileti' | 'tekrar'> }) {
  const duz = [satir.sayi === null ? null : `${satir.sayi.toLocaleString('tr-TR')} kayıt`, satir.ileti].filter(Boolean).join(' · ') || '—';
  const t = satir.tekrar ?? null;
  if (t === null) return <>{duz}</>;
  const sayilar = [t.belgeler.length > 0 ? `${t.belgeler.length} belge` : null, `${t.deneme} deneme`, `ilk ${zamanMetni(t.ilk)}`].filter(Boolean).join(' · ');
  if (t.belgeler.length === 0) return <>{duz} <span className="tc-gunluk-tekrar-sayi">({sayilar})</span></>;
  return (
    <details className="tc-gunluk-tekrar">
      <summary>{duz} <span className="tc-gunluk-tekrar-sayi">({sayilar})</span></summary>
      <ul aria-label="Etkilenen belgeler">{t.belgeler.map((b) => <li key={b}>{b}</li>)}</ul>
    </details>
  );
}
