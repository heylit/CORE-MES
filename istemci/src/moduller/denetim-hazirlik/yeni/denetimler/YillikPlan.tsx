import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { DenetimPlani, DenetimPlanlariCevabi, PlanFarki, PlanOnaylaGovdesi } from '#paylasilan/sozlesme/denetim-plani.ts';
import { AcilirBolum, Bant, Dugme, DurumKutusu, Kart, Pencere, Rozet, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useTekGonderim } from '../../../../ortak/veri/korumali-komut.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { gunMetni } from './kurallar.ts';

// Yıllık planın onayı (4881 D4): kim onayladı, onaydan sonra ne değişti. Onaysız plan denetimi durdurmaz.
const PLAN_UCU = '/denetim-hazirlik/denetim-planlari';
export const PLAN_ANAHTARI = ['denetim-hazirlik', 'denetim-planlari'] as const;

const ALAN = { bolum: 'Bölüm', liste: 'Soru listesi', denetci: 'Denetçi', tarih: 'Tarih' } as const;
const farkMetni = (f: PlanFarki): string =>
  f.tur === 'eklendi' ? 'onaydan sonra eklendi' : f.tur === 'cikti' ? 'plandan çıktı' : f.alanlar.map((a) => `${ALAN[a.alan]}: ${a.eski} yerine ${a.yeni}`).join('; ');

export function planRozeti(p: DenetimPlani): { ton: 'tamam' | 'uyari' | 'pasif'; metin: string } {
  if (p.onaylar.length === 0) return p.satirlar.length === 0 ? { ton: 'pasif', metin: 'Plan yok' } : { ton: 'uyari', metin: 'Onaysız' };
  return p.fark.length === 0 ? { ton: 'tamam', metin: 'Onaylı' } : { ton: 'uyari', metin: `Onaydan sonra ${String(p.fark.length)} değişiklik` };
}
const onayMetni = (o: DenetimPlani['onaylar'][number]): string => `${gunMetni(o.zaman)} tarihinde ${o.kisi.ad} onayladı`;

function PlanSatirlari({ satirlar, etiket }: { satirlar: DenetimPlani['satirlar']; etiket: string }) {
  return (
    <ul className="tc-dhv-liste" aria-label={etiket}>
      {satirlar.map((s) => (
        <li key={s.denetimId}><span className="tc-dhv-ad"><b>{`${gunMetni(s.planTarihi)} · ${s.bolum}`}</b><small>{`${s.no} · ${s.liste} · Denetçi: ${s.denetci.ad}`}</small></span></li>
      ))}
    </ul>
  );
}

function PlanPenceresi({ ilk, guncel, onaylayan, kapat, yenile }: {
  ilk: DenetimPlani; guncel: DenetimPlani | undefined; onaylayan: boolean; kapat: () => void; yenile: () => Promise<unknown>;
}) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  // Onaylanan, ekranda duran plandır: arada değişirse kişi yeni hâlini açmadan onaylayamaz.
  const [p, goster] = useState(ilk);
  const [degisti, degistiYaz] = useState(false);
  const onayla = useTekGonderim<PlanOnaylaGovdesi, DenetimPlanlariCevabi>({
    mutationFn: (g) => api.post(`${PLAN_UCU}/${String(p.yil)}/onayla`, g),
    onSuccess: (c) => {
      istemci.setQueryData(PLAN_ANAHTARI, c);
      void istemci.invalidateQueries({ queryKey: ['denetim-hazirlik', 'eksikler'] });
      bildir('tamam', `${String(p.yil)} planı onaylandı`);
      kapat();
    },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Plan onaylanamadı.')); degistiYaz(true); void yenile(); },
  });
  const son = p.onaylar[0];
  return (
    <Pencere
      acik kapat={kapat} baslik={`${String(p.yil)} iç denetim planı`}
      alt={(
        <>
          <Dugme onClick={kapat}>{onaylayan ? 'Vazgeç' : 'Kapat'}</Dugme>
          {onaylayan && (
            <Dugme tur="birincil" simge="check" disabled={p.engel !== null || degisti} yukleniyor={onayla.isPending} onClick={() => { onayla.mutate({ ozet: p.ozet }); }}>
              {`${String(p.yil)} planını onayla`}
            </Dugme>
          )}
        </>
      )}
    >
      <div className="tc-dhv">
        {degisti && (
          <Bant ton="uyari" eylem={<Dugme simge="rotate" disabled={guncel === undefined} onClick={() => { if (guncel) { goster(guncel); degistiYaz(false); } }}>Yeni hâlini göster</Dugme>}>
            Onay yazılmadı. Planın son hâline bakıp yeniden onaylayın.
          </Bant>
        )}
        <p>{son === undefined ? 'Bu plan henüz onaylanmadı.' : `${onayMetni(son)}.`}</p>
        {p.fark.length > 0 && (
          <section>
            <h3>Onaydan sonra değişenler</h3>
            <ul className="tc-dhv-liste" aria-label="Onaydan sonra değişenler">
              {p.fark.map((f) => <li key={f.denetimId}><span className="tc-dhv-ad"><b>{f.bolum}</b><small>{`${f.no} · ${farkMetni(f)}`}</small></span></li>)}
            </ul>
          </section>
        )}
        <section>
          <h3>{`Planlanan denetimler (${String(p.satirlar.length)})`}</h3>
          {p.satirlar.length === 0 ? <p>Bu yıl için planlanmış denetim yok.</p> : <PlanSatirlari satirlar={p.satirlar} etiket="Planlanan denetimler" />}
        </section>
        {p.onaylar.map((o) => (
          <AcilirBolum key={o.sira} baslik={`${String(o.sira)}. onay: ${onayMetni(o)}`} sayi={o.satirlar.length}>
            <PlanSatirlari satirlar={o.satirlar} etiket={`${String(o.sira)}. onaydaki plan`} />
          </AcilirBolum>
        ))}
        {onaylayan && p.engel !== null && <p className="tc-dhv-not">{p.engel}</p>}
      </div>
    </Pencere>
  );
}

export function YillikPlan() {
  const onaylayan = useYetki().var('denetim-hazirlik.plan-onayla');
  const [acik, acikYaz] = useState<DenetimPlani | null>(null);
  const sorgu = useQuery({ queryKey: PLAN_ANAHTARI, queryFn: () => api.get<DenetimPlanlariCevabi>(PLAN_UCU) });
  const planlar = sorgu.data?.planlar;
  return (
    <Kart baslik="Yıllık plan">
      {planlar === undefined
        ? (sorgu.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Yıllık plan alınamadı.')} yenile={() => { void sorgu.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />)
        : (
          <ul className="tc-dhv-liste" aria-label="Yıllık planlar">
            {planlar.map((p) => {
              const rozet = planRozeti(p);
              const son = p.onaylar[0];
              const onaylanir = onaylayan && p.engel === null;
              return (
                <li key={p.yil} className="tc-dhv-plan">
                  <span className="tc-dhv-ad">
                    <b>{`${String(p.yil)} planı`} <Rozet ton={rozet.ton}>{rozet.metin}</Rozet></b>
                    <small>{[`${String(p.satirlar.length)} denetim`, ...(son ? [onayMetni(son)] : [])].join(' · ')}</small>
                  </span>
                  <Dugme {...(onaylanir ? { simge: 'check' as const } : { simge: 'eye' as const, 'aria-label': `${String(p.yil)} planını gör` })} onClick={() => { acikYaz(p); }}>
                    {onaylanir ? `${String(p.yil)} planına bak ve onayla` : 'Planı gör'}
                  </Dugme>
                </li>
              );
            })}
          </ul>
        )}
      {acik && <PlanPenceresi ilk={acik} guncel={planlar?.find((p) => p.yil === acik.yil)} onaylayan={onaylayan} kapat={() => { acikYaz(null); }} yenile={() => sorgu.refetch()} />}
    </Kart>
  );
}
