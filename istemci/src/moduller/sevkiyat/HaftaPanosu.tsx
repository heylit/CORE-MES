// Sevkiyat · Hafta (4316): haftanın yedi günü tek bakışta. Her gün başlığında o günün Gidecek ve Gelecek sayısı ile plan durumu;
// başlığa basınca o günün planı açılır. Kartlar, şerit ve gecikmiş bölümü sonraki dilimlerde bu kabuğa gelir.
import { useMemo, useState } from 'react';
import type { HaftaGunu, KalemYonu } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, DurumKutusu, Rozet, Simge, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { bugun as bugunGetir, gunKaydir } from './bicim.ts';
import { haftaGorunumu } from './hafta-gorunumu.ts';
import { haftaGunu, kisaTarih } from './tum-isler.ts';
import { useHafta } from './veri.ts';
import './hafta.css';

const GUN_KISA = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const PLAN: Record<HaftaGunu['plan'], { ad: string; ton: RozetTonu }> = {
  yok: { ad: 'Plan yok', ton: 'pasif' }, taslak: { ad: 'Taslak', ton: 'uyari' }, onayli: { ad: 'Onaylı', ton: 'tamam' },
};
const IKI_YON: ReadonlySet<KalemYonu> = new Set<KalemYonu>(['gidis', 'gelis']);

export const haftaBasi = (iso: string): string => gunKaydir(iso, -haftaGunu(iso));

export function haftaAdi(bas: string): string {
  const son = gunKaydir(bas, 6);
  const [, a1, g1] = bas.split('-').map(Number);
  const [y2, a2, g2] = son.split('-').map(Number);
  return a1 === a2 ? `${g1}–${g2} ${AYLAR[(a2 ?? 1) - 1]} ${y2}` : `${g1} ${AYLAR[(a1 ?? 1) - 1]} – ${g2} ${AYLAR[(a2 ?? 1) - 1]} ${y2}`;
}

export function HaftaPanosu({ gunuAc }: { gunuAc: (tarih: string) => void }) {
  const [bas, setBas] = useState(() => haftaBasi(bugunGetir()));
  const sorgu = useHafta(bas);
  const veri = sorgu.data?.baslangic === bas ? sorgu.data : undefined;
  const bugun = veri?.bugun ?? bugunGetir();
  const gunler = useMemo<HaftaGunu[]>(
    () => veri?.gunler ?? Array.from({ length: 7 }, (_, i) => ({ tarih: gunKaydir(bas, i), plan: 'yok' as const, aracSayisi: 0 })),
    [veri, bas],
  );
  const gorunum = useMemo(() => haftaGorunumu(veri?.ogeler ?? [], gunler, IKI_YON), [veri, gunler]);

  return (
    <section className="tc-hf" aria-label="Haftalık sevk planı">
      <div className="tc-hf-arac">
        <div className="tc-hf-hafta">
          <Dugme simge="chev-left" aria-label="Önceki hafta" onClick={() => setBas(gunKaydir(bas, -7))} />
          <b className="tc-hf-hafta-ad">{haftaAdi(bas)}</b>
          <Dugme simge="chev-right" aria-label="Sonraki hafta" onClick={() => setBas(gunKaydir(bas, 7))} />
          <Dugme disabled={bas === haftaBasi(bugunGetir())} onClick={() => setBas(haftaBasi(bugunGetir()))}>Bu hafta</Dugme>
        </div>
        {veri && (gorunum.serit.length > 0 || gorunum.gecikmis.length > 0) && (
          <span className="tc-hf-not">
            {gorunum.serit.length > 0 && <span>Plana alınacak <b className="mono">{gorunum.serit.length}</b></span>}
            {gorunum.gecikmis.length > 0 && <span>Gecikmiş <b className="mono">{gorunum.gecikmis.length}</b></span>}
          </span>
        )}
      </div>

      {sorgu.isError && !veri ? (
        <DurumKutusu durum="hata" hata={sorgu.error} mesaj="Hafta yüklenemedi" yenile={() => void sorgu.refetch()} />
      ) : (
        <ol className="tc-hf-pano" aria-busy={!veri || undefined}>
          {gorunum.gunler.map(({ gun, gidis, gelis }, i) => (
            <li key={gun.tarih} className="tc-hf-sutun" data-bugun={gun.tarih === bugun || undefined} data-gecmis={gun.tarih < bugun || undefined}>
              <button type="button" className="tc-hf-gun-baslik" onClick={() => gunuAc(gun.tarih)} aria-label={`${GUN_KISA[i]} ${kisaTarih(gun.tarih)} günün planını aç`}>
                <span className="tc-hf-gun-ad">
                  <b>{GUN_KISA[i]}</b> <span className="mono">{kisaTarih(gun.tarih)}</span>
                  {gun.tarih === bugun && <span className="tc-hf-bugun">Bugün</span>}
                </span>
                <span className="tc-hf-gun-sayi">
                  <span title="Gidecek" data-yon="gidis"><Simge ad="upload" boyut="k" />{veri ? gidis.length : '–'}</span>
                  <span title="Gelecek" data-yon="gelis"><Simge ad="download" boyut="k" />{veri ? gelis.length : '–'}</span>
                </span>
                <Rozet ton={PLAN[gun.plan].ton} gorunum="cizgi">{PLAN[gun.plan].ad}{gun.aracSayisi > 0 ? ` · ${gun.aracSayisi} araç` : ''}</Rozet>
              </button>
              {veri && gidis.length + gelis.length === 0 && <p className="tc-hf-bos">İş yok</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
