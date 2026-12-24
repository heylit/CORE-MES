import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { mesaiPenceresiniCoz, mesaideMi, saatCoz } from '#paylasilan/mesai-penceresi.ts';
import type { EngelKipi, MesaiDisiAyari, MesaiDisiCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import { Dugme, DurumKutusu, Girdi, Kart, useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { useKaydedilmemis } from './kaydedilmemis.tsx';
import './mesai-disi.css';

// Mesai dışı kullanım (4119 dilim 4c, karar B "Tek kart"): kip, mesai saatleri ve muaf roller tek kartta, tek kayıtla. Kart
// kaydetmeden önce sonucu tek cümleyle ve 24 saat şeridiyle gösterir. Engelle seçiliyken kişinin kendi rolü muaf değilse uyarır;
// uyarı kaydı engellemez. Düzenleme yalnız güvenlik yöneticisinde; öbürüne salt okunur. Veri Güvenlik Merkezi'nin ucundadır.
const MESAI_ANAHTARI = ['guvenlik', 'mesai-disi'] as const;
const KORUMA_ANAHTARI = ['guvenlik', 'koruma'] as const;

const KIPLER: readonly { deger: EngelKipi; baslik: string }[] = [
  { deger: 'kapali', baslik: 'Kapalı' },
  { deger: 'kaydet', baslik: 'Yalnız kaydet' },
  { deger: 'engelle', baslik: 'Engelle' },
];
const SAATLER = Array.from({ length: 24 }, (_, i) => i);

interface Taslak { kip: EngelKipi; baslangic: string; bitis: string; muafRoller: string[] }

const taslakYap = (a: MesaiDisiAyari): Taslak => {
  const [baslangic = '', bitis = ''] = a.pencere.split('-');
  return { kip: a.kip, baslangic, bitis, muafRoller: [...a.muafRoller] };
};

function saatHatasi(metin: string): string | undefined {
  return saatCoz(metin) === null ? '24 saat düzeninde SS:DD yazın, örneğin 07:00.' : undefined;
}

export function MesaiDisiKarti() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const oturum = useOturum().data;
  const yonetir = oturum?.islemler.includes('guvenlik.yonet') === true;
  // Okuma yetkisi olmayana istek de gitmez: yetki reddi Güvenlik Merkezi'nin serisine sayılırdı.
  const gorur = oturum?.islemler.includes('guvenlik.oku') === true;
  const veri = useQuery({ queryKey: MESAI_ANAHTARI, queryFn: () => api.get<MesaiDisiCevabi>('/guvenlik/mesai-disi'), enabled: gorur });
  const [taslak, taslakYaz] = useState<Taslak | null>(null);
  useKaydedilmemis('Mesai dışı kullanım', taslak !== null);

  const kaydet = useMutation({
    mutationFn: (t: Taslak) => {
      const sunucu = veri.data;
      if (!sunucu) throw new Error('Ayar okunmadı.');
      const beklenen: MesaiDisiAyari = { kip: sunucu.kip, pencere: sunucu.pencere, muafRoller: sunucu.muafRoller };
      return api.post<MesaiDisiCevabi>('/guvenlik/mesai-disi/degistir', { kip: t.kip, pencere: `${t.baslangic}-${t.bitis}`, muafRoller: t.muafRoller, beklenen });
    },
    onSuccess: (guncel) => {
      istemci.setQueryData(MESAI_ANAHTARI, guncel);
      taslakYaz(null);
      void istemci.invalidateQueries({ queryKey: KORUMA_ANAHTARI });
      bildir('tamam', 'Mesai dışı kullanım ayarı kaydedildi.');
    },
    onError: (hata) => {
      bildir('hata', hataIletisi(hata, 'Ayar kaydedilemedi.'));
      if (hata instanceof ApiHatasi && hata.durum === 409) { taslakYaz(null); void veri.refetch(); }
    },
  });

  if (!gorur) return null;
  const baslik = 'Otomatik engel: mesai dışı kullanım';
  if (!veri.data) {
    return (
      <Kart baslik={baslik}>
        {veri.isPending && <DurumKutusu durum="yukleniyor" />}
        {veri.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(veri.error, 'Ayar alınamadı.')} yenile={() => { void veri.refetch(); }} />}
      </Kart>
    );
  }
  const sunucu = veri.data;
  const t = taslak ?? taslakYap(sunucu);
  const degis = (yeni: Partial<Taslak>) => { taslakYaz({ ...t, ...yeni }); };
  const kapali = t.kip === 'kapali';
  const pasif = !yonetir || kaydet.isPending;
  // Kapalı kipte saat ve roller soluk ve kilitli; değerleri kayıtlı kalır.
  const kilitli = pasif || kapali;
  const basHatasi = saatHatasi(t.baslangic);
  const bitHatasi = saatHatasi(t.bitis);
  const { pencere, hata: pencereHatasi } = mesaiPenceresiniCoz(`${t.baslangic}-${t.bitis}`);
  const ayniSaat = basHatasi === undefined && bitHatasi === undefined && pencereHatasi !== null;
  const gecerli = pencere !== null;
  const degisti = taslak !== null;
  const rolAdi = new Map(sunucu.roller.map((r) => [r.kod, r.ad]));
  const muafAdlari = t.muafRoller.map((k) => rolAdi.get(k) ?? k);
  const kendiMuaf = (oturum?.roller ?? []).some((r) => t.muafRoller.includes(r));
  const ertesiGun = pencere !== null && pencere.bitisDk < pencere.baslangicDk;
  const ozet = !gecerli ? null
    : `Mesai ${t.baslangic} ile ${t.bitis}${ertesiGun ? ' (ertesi gün)' : ''} arası. `
      + (t.kip === 'engelle' ? 'Bunun dışında giriş reddedilir.' : t.kip === 'kaydet' ? 'Bunun dışındaki giriş yalnız kaydedilir.' : 'Kural kapalı; giriş sayılmaz.')
      + (muafAdlari.length > 0 ? ` Muaf: ${muafAdlari.join(', ')}.` : ' Muaf rol yok.')
      + ' Açık oturumlar kesilmez.';
  // Radyo grubu düzeni: grup Tab'da tek durak, ok tuşları seçimi gezdirir.
  const kipTusu = (o: KeyboardEvent<HTMLButtonElement>) => {
    const adim = o.key === 'ArrowRight' || o.key === 'ArrowDown' ? 1 : o.key === 'ArrowLeft' || o.key === 'ArrowUp' ? -1 : 0;
    if (adim === 0) return;
    o.preventDefault();
    const sira = (KIPLER.findIndex((k) => k.deger === t.kip) + adim + KIPLER.length) % KIPLER.length;
    const yeni = KIPLER[sira];
    if (yeni === undefined) return;
    degis({ kip: yeni.deger });
    const dugmeler = o.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    dugmeler?.[sira]?.focus();
  };

  const rolDegis = (kod: string) => {
    degis({ muafRoller: t.muafRoller.includes(kod) ? t.muafRoller.filter((k) => k !== kod) : [...t.muafRoller, kod] });
  };

  return (
    <Kart baslik={baslik}>
      <div className="tc-mesai">
        <p className="tc-mesai-aciklama">
          Mesai penceresi dışında giriş yapan kişi Güvenlik Merkezi Otomatik engeller listesine yazılır. Saat tesis saatidir; pencere her gün aynıdır.
          {!yonetir && ' Değiştirmek için güvenlik yöneticisi yetkisi gerekir.'}
        </p>

        <div className="tc-mesai-bolum">
          <p className="tc-mesai-etiket" id="tc-mesai-kip">Kip</p>
          <div className="tc-mesai-segment" role="radiogroup" aria-labelledby="tc-mesai-kip">
            {KIPLER.map((k) => (
              <button
                key={k.deger} type="button" role="radio" aria-checked={t.kip === k.deger} disabled={pasif}
                tabIndex={t.kip === k.deger ? 0 : -1}
                className={t.kip === k.deger ? 'tc-mesai-seg tc-mesai-seg-secili' : 'tc-mesai-seg'}
                onClick={() => { degis({ kip: k.deger }); }} onKeyDown={kipTusu}
              >{k.baslik}</button>
            ))}
          </div>
        </div>

        <fieldset className={kapali ? 'tc-mesai-govde tc-mesai-soluk' : 'tc-mesai-govde'} disabled={kilitli}>
          <legend className="tc-mesai-etiket">Mesai saatleri</legend>
          <div className="tc-mesai-saatler">
            <Girdi
              etiket="Başlangıç" value={t.baslangic} disabled={kilitli} inputMode="numeric" maxLength={5} placeholder="07:00" autoComplete="off"
              hata={basHatasi} onChange={(o) => { degis({ baslangic: o.target.value.trim() }); }}
            />
            <Girdi
              etiket="Bitiş" value={t.bitis} disabled={kilitli} inputMode="numeric" maxLength={5} placeholder="19:00" autoComplete="off"
              hata={bitHatasi ?? (ayniSaat ? 'Başlangıç ve bitiş aynı olamaz.' : undefined)}
              ipucu={ertesiGun ? 'Ertesi gün: pencere gece yarısını geçer.' : undefined}
              onChange={(o) => { degis({ bitis: o.target.value.trim() }); }}
            />
          </div>
          {pencere !== null && (
            <div className="tc-mesai-serit-alani">
              <ol className="tc-mesai-serit" aria-label="24 saatte mesai ve mesai dışı">
                {SAATLER.map((s) => {
                  const mesai = mesaideMi(pencere, s * 60);
                  return <li key={s} className={mesai ? 'tc-mesai-saat tc-mesai-ici' : 'tc-mesai-saat tc-mesai-disi'} aria-label={`${String(s).padStart(2, '0')}:00 ${mesai ? 'mesai' : 'mesai dışı'}`} />;
                })}
              </ol>
              <div className="tc-mesai-cetvel" aria-hidden="true"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
              <ul className="tc-mesai-lejant">
                <li><span className="tc-mesai-renk tc-mesai-ici" aria-hidden="true" />Mesai (giriş serbest)</li>
                <li><span className="tc-mesai-renk tc-mesai-disi" aria-hidden="true" />Mesai dışı</li>
              </ul>
            </div>
          )}

          <p className="tc-mesai-etiket" id="tc-mesai-roller">Muaf roller</p>
          <div className="tc-mesai-ciplar" role="group" aria-labelledby="tc-mesai-roller">
            {sunucu.roller.length === 0 && <p className="tc-mesai-bos">Tanımlı rol yok; muaf rol seçilemez.</p>}
            {sunucu.roller.map((r) => {
              const secili = t.muafRoller.includes(r.kod);
              return (
                <button
                  key={r.kod} type="button" role="checkbox" aria-checked={secili} disabled={kilitli}
                  className={secili ? 'tc-mesai-cip tc-mesai-cip-secili' : 'tc-mesai-cip'} onClick={() => { rolDegis(r.kod); }}
                >{r.ad}</button>
              );
            })}
          </div>
        </fieldset>

        {ozet !== null && <p className="tc-mesai-ozet" aria-live="polite">{ozet}</p>}
        {t.kip === 'engelle' && !kendiMuaf && (
          <div className="tc-mesai-uyari" role="note">
            <p className="tc-mesai-uyari-baslik">Kendinizi kilitleyebilirsiniz</p>
            <p>Rolünüz muaf değil: pencere dışında siz de giremezsiniz. Kendi rolünüzü muaf bırakmanız önerilir.</p>
          </div>
        )}

        {yonetir && (
          <div className="tc-mesai-eylemler">
            <Dugme disabled={!degisti || kaydet.isPending} onClick={() => { taslakYaz(null); }}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="check" disabled={!degisti || !gecerli} yukleniyor={kaydet.isPending} onClick={() => { kaydet.mutate(t); }}>
              Kaydet
            </Dugme>
          </div>
        )}
      </div>
    </Kart>
  );
}
