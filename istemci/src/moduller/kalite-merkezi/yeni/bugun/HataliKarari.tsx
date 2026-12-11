import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { KmHataliBekleyenCevabi, KmHataliKararCevabi, KmHataliKararGovdesi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { CokSatir, Dugme, OnayPenceresi, Secim, Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { TELAFI_YETKISI, telafiAdresi } from '../../../uretim-emirleri/disari.ts';
import { siradakiNo, yeniKimlik } from '../veri.ts';

type Kayit = KmHataliBekleyenCevabi['kayitlar'][number];
type Karar = KmHataliKararGovdesi['karar'];
type Ciddiyet = KmHataliKararGovdesi['ciddiyet'];

export const HATALI_ANAHTARI = ['kalite-merkezi', 'hatali', 'bekleyenler'] as const;
const YOKLAMA_MS = 15_000;
const KARARLAR: { deger: Karar; baslik: string }[] = [
  { deger: 'rework', baslik: 'Rework (yeniden işle)' }, { deger: 'kabul', baslik: 'Kabul (olduğu gibi)' }, { deger: 'sartli_kabul', baslik: 'Şartlı kabul' },
  { deger: 'hurda', baslik: 'Hurda' }, { deger: 'red', baslik: 'Red (MRB sonra)' },
];
// Sözleşmedeki KM_CIDDIYETLER ile aynı sıra; istemci paylaşılanı yalnız tip olarak ithal eder (zod istemci paketine girmesin).
const CIDDIYETLER: readonly Ciddiyet[] = ['Kritik', 'Majör', 'Minör'];
// 2731 b: arşivdeki (iptal, kapanışı açık) emrin hatalı kaydında rework verilmez; sunucu da reddeder (HATALI_ARSIVDE_REWORK).
const kararlar = (k: Kayit | null) => (k?.arsivde ? KARARLAR.filter((x) => x.deger !== 'rework') : KARARLAR);
const KARAR_ADI: Record<Karar, string> = {
  rework: 'reworke gönderildi', kabul: 'kabul edildi', sartli_kabul: 'şartlı kabul edildi', hurda: 'hurdaya ayrıldı', red: 'reddedildi',
};
// 4019: parçanın çıktığı makine; 4019 öncesi kayıtta ya da makinesi bilinmeyen adımda yoktur (listede "—", cümlede "bilinmiyor"; uydurulmaz).
const makineMetni = (k: Kayit): string => (k.makine ? `${k.makine.kod} ${k.makine.ad}` : '—');
const saat = (zaman: string): string => new Date(zaman).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// 1034, 1038 a: terminalde "Hatalı" ile ayrılan parça kalite kararını bekler. Karar aynı işlemde NCR açar (numarası NCR formundaki gibi
// sıradaki numara); rework planlamaya düşer, hurda ve red kolu kapatır, kabul ve şartlı kabul parçayı ana partiye katar (1211; şartlı
// kabulde şart notu zorunludur, stok şartlı olur). Liste yalnız onaylayabilen kişide istenir ve görünür.
export function HataliKarari({ ncrler }: { ncrler: readonly { no?: unknown }[] }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const git = useNavigate();
  // 4322 a: hurda ve red eksik adet bırakır; emir açabilen kişiye telafi açılışı bildirimde önerilir (pencere emir sayfasınındır).
  const telafiAcar = ((useOturum().data?.islemler ?? []) as readonly string[]).includes(TELAFI_YETKISI);
  const [secili, seciliYaz] = useState<Kayit | null>(null);
  // 2754 a/a: karar ve ciddiyet seçimsiz açılır; ikisi de seçilmeden yazılmaz (yanlış varsayılan dalgınlıkla onaylanmasın).
  const [karar, kararYaz] = useState<Karar | ''>('');
  const [ciddiyet, ciddiyetYaz] = useState<Ciddiyet | ''>('');
  const [eksikGoster, eksikGosterYaz] = useState(false);
  const [not, notYaz] = useState('');
  const liste = useQuery({
    queryKey: HATALI_ANAHTARI,
    queryFn: () => api.get<KmHataliBekleyenCevabi>('/kalite-merkezi/hatali/bekleyenler'),
    refetchInterval: YOKLAMA_MS,
  });
  const gonder = useMutation({
    // Karar bir kezdir ve tekrar korumalıdır: cevabı kaybolan gönderim aynı kimlik ve aynı NCR kimliğiyle yinelenir.
    mutationFn: ({ kayit, govde }: { kayit: Kayit; govde: KmHataliKararGovdesi }) => tekrarKorumaliGonder((d) => api.post<KmHataliKararCevabi>(
      `/kalite-merkezi/hatali/${String(kayit.id)}/karar`, govde,
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
    )),
    onSuccess: (cevap, { kayit, govde }) => {
      seciliYaz(null);
      const eksik = govde.karar === 'hurda' || govde.karar === 'red';
      bildir('tamam', `${kayit.uretimEmri.emirNo}: ${String(kayit.adet)} adet ${KARAR_ADI[govde.karar]}, ${govde.ncrNo} açıldı${cevap.uyari ? `. ${cevap.uyari}` : ''}`,
        eksik && telafiAcar ? { eylem: { etiket: 'Telafi emri aç', yap: () => { void git(telafiAdresi(kayit.uretimEmri.id)); } } } : undefined);
      istemci.setQueryData<KmHataliBekleyenCevabi>(HATALI_ANAHTARI, (o) => o && { kayitlar: o.kayitlar.filter((k) => k.id !== kayit.id) });
      void istemci.invalidateQueries({ queryKey: HATALI_ANAHTARI });
    },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Karar verilemedi.')); },
  });

  const kayitlar = liste.data?.kayitlar ?? [];
  if (kayitlar.length === 0) return null;
  const ac = (k: Kayit) => { kararYaz(''); ciddiyetYaz(''); notYaz(''); eksikGosterYaz(false); seciliYaz(k); };
  const onayla = () => {
    if (secili === null) return;
    if (karar === '' || ciddiyet === '') { eksikGosterYaz(true); return; }
    gonder.mutate({
      kayit: secili,
      govde: { karar, ciddiyet, not: not.trim() || null, ncrKimlik: yeniKimlik('ncr'), ncrNo: siradakiNo(ncrler, 'NCR') },
    });
  };

  return (
    <section className="tc-km1-grup" aria-label="Hatalı parça kararı">
      <h3 className="tc-km1-grup-baslik">
        <Simge ad="alert" /> Hatalı parça kararı <span className="tc-km1-soluk">{kayitlar.length}</span>
      </h3>
      <ul className="tc-km1-liste">
        {kayitlar.map((k) => (
          <li key={k.id} className="tc-km1-gorev" data-oncelik="1">
            <div className="tc-km1-gorev-metin">
              <b>{k.uretimEmri.emirNo} | Op {k.isEmri.opNo} | {k.uretimEmri.parcaNo}</b>
              <small>
                Makine: {makineMetni(k)} | {k.hurdaNedeni.ad} | {k.adet} adet | {k.kisi.ad ?? `#${String(k.kisi.id)}`}, {saat(k.zaman)}{k.aciklama ? ` | ${k.aciklama}` : ''}
              </small>
            </div>
            <span className="tc-km1-gorev-eylem">
              <Dugme tur="birincil" disabled={gonder.isPending} onClick={() => { ac(k); }}>Karar ver</Dugme>
            </span>
          </li>
        ))}
      </ul>
      <OnayPenceresi
        acik={secili !== null} baslik="Hatalı parça kararı" onayMetni="Kararı yaz" tehlikeli={karar === 'hurda' || karar === 'red'} yukleniyor={gonder.isPending}
        onayla={onayla} vazgec={() => { seciliYaz(null); }}
      >
        {secili && (
          <>
            <p>{secili.uretimEmri.emirNo} Op {secili.isEmri.opNo} ({secili.isEmri.ad}), makine {secili.makine ? makineMetni(secili) : 'bilinmiyor'}: {secili.adet} adet, {secili.hurdaNedeni.ad}. Karar geri alınamaz; aynı işlemde NCR açılır.</p>
            {secili.arsivde && <p className="tc-km1-soluk">Emir arşivde; rework verilemez, hurda, red ya da kabul verin.</p>}
            <div className="tc-km1-alanlar">
              <Secim
                etiket="Karar" value={karar} required bosSecenek="Seçiniz" hata={eksikGoster && karar === '' ? 'Karar seçin.' : undefined}
                onChange={(o) => { kararYaz(o.target.value as Karar | ''); }} secenekler={kararlar(secili)}
              />
              <Secim
                etiket="Ciddiyet" value={ciddiyet} required bosSecenek="Seçiniz" hata={eksikGoster && ciddiyet === '' ? 'Ciddiyet seçin.' : undefined}
                onChange={(o) => { ciddiyetYaz(o.target.value as Ciddiyet | ''); }}
                secenekler={CIDDIYETLER.map((c) => ({ deger: c, baslik: c }))}
              />
              <CokSatir
                etiket={karar === 'sartli_kabul' ? 'Şart' : 'Gerekçe'} value={not} maxLength={500} required={karar === 'sartli_kabul'}
                onChange={(o) => { notYaz(o.target.value); }}
              />
            </div>
          </>
        )}
      </OnayPenceresi>
    </section>
  );
}
