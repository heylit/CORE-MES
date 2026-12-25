import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Vekalet, VekaletAdayIslemi, VekaletDurumu, VekaletEkleCevabi, VekaletEkleGovdesi, VekaletIptalGovdesi, VekaletlerCevabi, VekaletSecenekleriCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { islemAdi } from '#paylasilan/islem-adlari.ts';
import { CokSatir, Dugme, Girdi, IsaretKutusu, OnayPenceresi, Pencere, Rozet, Secim, Tablo, useBildirim, useIzgaraListesi, type Sutun } from '../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../ortak/veri/api.ts';
import { addDays, todayStr } from '../merkez/util.ts';
import './onay.css';

const DURUM: Record<VekaletDurumu, { ad: string; ton: 'bilgi' | 'tamam' | 'pasif' | 'hata' }> = {
  planli: { ad: 'Planlı', ton: 'bilgi' }, etkin: { ad: 'Etkin', ton: 'tamam' }, bitti: { ad: 'Bitti', ton: 'pasif' }, iptal: { ad: 'İptal', ton: 'hata' },
};
const gun = (t: string) => new Date(`${t}T00:00:00`).toLocaleDateString('tr-TR');
const ANAHTAR = ['kisiler', 'vekaletler'] as const;
const SATIN_ALMA: VekaletAdayIslemi = 'satin-alma.onayla';

// 4421 (4415 a): onaycı kendi adına, satın alma yöneticisi herkes adına vekalet verir. Tarih ve vekil kuralları sunucudadır (KIS-V4, V5);
// form yalnız boş alanı göndermez.
function YeniVekalet({ acik, kapat, herkesAdina, benId }: { acik: boolean; kapat: () => void; herkesAdina: boolean; benId: number }) {
  const { data } = useQuery({ queryKey: [...ANAHTAR, 'secenekler'], queryFn: () => api.get<VekaletSecenekleriCevabi>('/kisiler/vekaletler/secenekler'), enabled: acik });
  const bugun = todayStr();
  const [veren, verenYaz] = useState(String(benId));
  const [vekil, vekilYaz] = useState('');
  const [bas, basYaz] = useState(bugun);
  const [son, sonYaz] = useState(addDays(bugun, 7));
  const [aciklama, aciklamaYaz] = useState('');
  const [secilen, secilenYaz] = useState<readonly VekaletAdayIslemi[]>([SATIN_ALMA]);
  const { bildir } = useBildirim();
  const qc = useQueryClient();
  const verenler = data?.verenler ?? [];
  // Verenin kendi onayları; tek onayı varsa sorulmaz, o devredilir.
  const onaylar = verenler.find((k) => String(k.id) === veren)?.islemler ?? [];
  const islemler = onaylar.length === 1 ? [...onaylar] : onaylar.filter((i) => secilen.includes(i));
  const vekiller = (data?.vekiller ?? []).filter((k) => String(k.id) !== veren && islemler.every((i) => k.islemler.includes(i)));
  const kaydet = useMutation({
    mutationFn: () => api.post<VekaletEkleCevabi>('/kisiler/vekaletler/ekle', {
      verenKisiId: Number(veren), vekilKisiId: Number(vekil), baslangic: bas, bitis: son, aciklama, islemler,
    } satisfies VekaletEkleGovdesi),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ANAHTAR }); bildir('tamam', 'Vekalet tanımlandı.'); kapat(); },
    onError: (hata) => { bildir('hata', hataIletisi(hata, 'Vekalet kaydedilemedi.')); },
  });
  const eksik = islemler.length === 0 || !vekiller.some((k) => String(k.id) === vekil) || veren === '' || bas === '' || son === '';
  return (
    <Pencere acik={acik} kapat={kapat} baslik="Yeni vekalet" tur="yan"
      alt={<><Dugme onClick={kapat}>Vazgeç</Dugme><Dugme tur="birincil" simge="check" disabled={eksik} yukleniyor={kaydet.isPending} onClick={() => kaydet.mutate()}>Vekalet ver</Dugme></>}>
      <div className="sa-vekalet-form">
        {herkesAdina
          ? <Secim etiket="Vekalet veren (onaycı)" required value={veren} onChange={(e) => verenYaz(e.target.value)} secenekler={verenler.map((k) => ({ deger: String(k.id), baslik: k.ad }))} />
          : <Girdi etiket="Vekalet veren" value={verenler.find((k) => k.id === benId)?.ad ?? 'Siz'} readOnly ipucu="Onaycı yalnız kendi adına vekalet verir." />}
        <Secim etiket="Vekil" required bosSecenek="Kişi seçin" value={vekil} onChange={(e) => vekilYaz(e.target.value)}
          secenekler={vekiller.map((k) => ({ deger: String(k.id), baslik: k.ad }))}
          ipucu="Vekil bu aralıkta veren yerine karar verir; kararda “vekaleten” yazar." />
        {onaylar.length > 1 && (
          <fieldset className="sa-vekalet-onaylar">
            <legend>Hangi onaylar</legend>
            {onaylar.map((i) => <IsaretKutusu key={i} etiket={islemAdi(i)} checked={secilen.includes(i)} onChange={(e) => secilenYaz(e.target.checked ? [...secilen, i] : secilen.filter((x) => x !== i))} />)}
          </fieldset>
        )}
        <div className="sa-vekalet-tarih">
          <Girdi etiket="Başlangıç" type="date" required min={bugun} value={bas} onChange={(e) => basYaz(e.target.value)} />
          <Girdi etiket="Bitiş" type="date" required min={bas || bugun} value={son} onChange={(e) => sonYaz(e.target.value)} />
        </div>
        <CokSatir etiket="Açıklama" value={aciklama} maxLength={500} onChange={(e) => aciklamaYaz(e.target.value)} />
        <p className="sa-vekalet-not">Vekil kendi açtığı ya da karar verdiği talebi onaylayamaz. Vekalet silinmez; iptal edilir ve geçmişte kalır.</p>
      </div>
    </Pencere>
  );
}

function sutunlar(iptalEt: (v: Vekalet) => void): Sutun<Vekalet>[] {
  return [
    { anahtar: 'veren', baslik: 'Veren', kes: true, sirala: true, csv: (v) => v.veren.ad, hucre: (v) => v.veren.ad },
    { anahtar: 'vekil', kartta: true, baslik: 'Vekil', kes: true, sirala: true, csv: (v) => v.vekil.ad, hucre: (v) => v.vekil.ad },
    { anahtar: 'onay', kartta: true, baslik: 'Onay', kes: true, csv: (v) => islemAdi(v.islem), hucre: (v) => islemAdi(v.islem) },
    { anahtar: 'bas', kartta: true, baslik: 'Başlangıç', mono: true, kirilmaz: true, sirala: true, csv: (v) => v.baslangic, hucre: (v) => gun(v.baslangic) },
    { anahtar: 'son', kartta: true, baslik: 'Bitiş', mono: true, kirilmaz: true, sirala: true, csv: (v) => v.bitis, hucre: (v) => gun(v.bitis) },
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, kartRozet: true, csv: (v) => DURUM[v.durum].ad, hucre: (v) => <Rozet ton={DURUM[v.durum].ton}>{DURUM[v.durum].ad}</Rozet> },
    { anahtar: 'aciklama', baslik: 'Açıklama', kes: true, bossaGizle: true, hucre: (v) => v.aciklama || null },
    { anahtar: 'tanimlayan', baslik: 'Tanımlayan', kes: true, hucre: (v) => v.tanimlayanAdi },
    { anahtar: 'iptal', baslik: 'İptal', kes: true, bossaGizle: true, csv: (v) => (v.iptal ? `${v.iptal.kisiAdi} ${v.iptal.zaman}` : ''),
      hucre: (v) => (v.iptal === null ? null : `${v.iptal.kisiAdi}, ${new Date(v.iptal.zaman).toLocaleDateString('tr-TR')}${v.iptal.not ? `: ${v.iptal.not}` : ''}`) },
    { anahtar: 'islem', baslik: 'İşlem', sabit: 'sag', kirilmaz: true, csv: false, suzgecsiz: true,
      hucre: (v) => (v.iptalEdebilir ? <Dugme simge="x" onClick={() => iptalEt(v)}>İptal et</Dugme> : null) },
  ];
}

// 4421: Onaylar > Vekaletler. Onaycı verdiği ve aldığı vekaleti, yönetici hepsini görür (sunucu süzer); yalnız vekil "Yeni vekalet" görmez.
export function Vekaletler() {
  const { data } = useQuery({ queryKey: ANAHTAR, queryFn: () => api.get<VekaletlerCevabi>('/kisiler/vekaletler') });
  const [kapsam, kapsamYaz] = useState<'gecerli' | 'hepsi'>('gecerli');
  const [yeni, yeniYaz] = useState(false);
  const [iptal, iptalYaz] = useState<Vekalet | null>(null);
  const [not, notYaz] = useState('');
  const { bildir } = useBildirim();
  const qc = useQueryClient();
  const iptalEt = useMutation({
    mutationFn: (v: Vekalet) => api.post<Vekalet>(`/kisiler/vekaletler/${v.id}/iptal`, { surum: v.surum, not } satisfies VekaletIptalGovdesi),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ANAHTAR }); bildir('tamam', 'Vekalet iptal edildi.'); iptalYaz(null); },
    onError: (hata) => { void qc.invalidateQueries({ queryKey: ANAHTAR }); bildir('hata', hataIletisi(hata, 'Vekalet iptal edilemedi.')); },
  });
  const tum = data?.vekaletler ?? [];
  const satirlar = kapsam === 'hepsi' ? tum : tum.filter((v) => v.durum === 'etkin' || v.durum === 'planli');
  const sut = sutunlar((v) => { notYaz(''); iptalYaz(v); });
  const izgara = useIzgaraListesi<Vekalet>({ anahtar: 'sa-vekaletler', sutunlar: sut, satirlar });
  return (
    <section className="sa-onay-bolum" aria-label="Vekaletler">
      <Tablo etiket="Vekaletler" kip="kayit" izgara={izgara.izgara} sutunlar={sut} satirlar={izgara.satirlar} satirAnahtari={(v) => v.id}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} bosMesaj={kapsam === 'hepsi' ? 'Vekalet yok.' : 'Geçerli vekalet yok.'}
        arac={{ gorunum: izgara.gorunum, suzgec: { etiket: 'Kapsam', secili: kapsam, sec: (d) => kapsamYaz(d as 'gecerli' | 'hepsi'), secenekler: [
          { deger: 'gecerli', baslik: 'Etkin ve planlı' }, { deger: 'hepsi', baslik: `Hepsi ${tum.length}` }] },
          sag: data?.yeniVerebilir ? <Dugme tur="birincil" simge="user-plus" onClick={() => yeniYaz(true)}>Yeni vekalet</Dugme> : undefined }} />
      {data && yeni && <YeniVekalet acik={yeni} kapat={() => yeniYaz(false)} herkesAdina={data.herkesAdina} benId={data.benId} />}
      <OnayPenceresi acik={iptal !== null} baslik="Vekaleti iptal et" onayMetni="İptal et" tehlikeli
        onayla={() => { if (iptal) iptalEt.mutate(iptal); }} vazgec={() => iptalYaz(null)}>
        {iptal && <p>{iptal.vekil.ad} artık {iptal.veren.ad} adına onay veremez. Verilmiş kararlar değişmez; vekalet geçmişte kalır.</p>}
        <CokSatir etiket="Not" value={not} maxLength={500} onChange={(e) => notYaz(e.target.value)} rows={2} />
      </OnayPenceresi>
    </section>
  );
}
