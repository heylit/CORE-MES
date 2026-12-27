import { useState } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type {
  IcDenetimCevabi, IcDenetimDuzenleGovdesi, IcDenetimIptalGovdesi, IcDenetimlerCevabi, IcDenetimPlanlaGovdesi, IcDenetimSatiri,
} from '#paylasilan/sozlesme/ic-denetimler.ts';
import { Bant, CokSatir, Dugme, DurumKutusu, FormPenceresi, Girdi, Kart, Pencere, Rozet, Secim, Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useForm, type AlanHatalari } from '../../../../ortak/veri/form.ts';
import { useKorumaliKomut, useTekGonderim } from '../../../../ortak/veri/korumali-komut.ts';
import { useKurumAdi } from '../../../../ortak/veri/kurum.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { useDenetim } from '../baglam.tsx';
import { yazdir } from '../disa-aktar.ts';
import { htmlUret } from '../kys/ortak.tsx';
import { ayir, denetciSecenekleri, denetimRozeti, gunMetni, hepsiCevapli, listeOner, UC } from './kurallar.ts';
import { Kademeler } from './Kademeler.tsx';
import { Rapor } from './Rapor.tsx';
import { PLAN_ANAHTARI, YillikPlan } from './YillikPlan.tsx';
import { Yurutme } from './Yurutme.tsx';
import './denetimler.css';

// İç denetimler (4881 D2b): planlanır, başlar, soru soru cevaplanır, biter. Eski iç denetim kaydı yanındaki sekmededir.

const ANAHTAR = ['denetim-hazirlik', 'ic-denetimler'] as const;
// Denetim eklenir, düzenlenir ya da iptal edilirse yıllık planın farkı da değişir.
const listeyiTazele = (istemci: QueryClient): void => {
  void istemci.invalidateQueries({ queryKey: ANAHTAR, exact: true });
  void istemci.invalidateQueries({ queryKey: PLAN_ANAHTARI });
};

interface PlanFormu { departmanNo: string; listeId: string; denetciId: string; planTarihi: string }

function PlanPenceresi({ kapat, kayit, liste, kaydedildi, yenile }: {
  kapat: () => void; kayit: IcDenetimCevabi | null; liste: IcDenetimlerCevabi; kaydedildi: (d: IcDenetimCevabi) => void; yenile?: () => Promise<IcDenetimCevabi | undefined>;
}) {
  const d = useDenetim();
  const ilk = (k: IcDenetimCevabi | null): PlanFormu => (k === null
    ? { departmanNo: '', listeId: listeOner(liste.listeler, ''), denetciId: '', planTarihi: liste.bugun }
    : { departmanNo: String(k.departman.no), listeId: String(k.liste.id), denetciId: String(k.denetci.id), planTarihi: k.planTarihi });
  const [surum, surumYaz] = useState(kayit?.surum ?? 0);
  const planla = useKorumaliKomut<IcDenetimPlanlaGovdesi, IcDenetimCevabi>({ gonder: (g, deneme) => api.post(UC, g, deneme) });
  const form = useForm<PlanFormu, IcDenetimCevabi>({
    ilk: ilk(kayit),
    dogrula: (x): AlanHatalari => ({
      ...(x.departmanNo === '' ? { departmanNo: 'Bölüm seçin.' } : {}), ...(x.listeId === '' ? { listeId: 'Soru listesi seçin.' } : {}),
      ...(x.denetciId === '' ? { denetciId: 'Denetçi seçin.' } : {}), ...(x.planTarihi === '' ? { planTarihi: 'Tarih girin.' } : {}),
    }),
    kaydet: (x) => {
      const g = { departmanNo: Number(x.departmanNo), listeId: Number(x.listeId), denetciId: Number(x.denetciId), planTarihi: x.planTarihi };
      return kayit === null ? planla.mutateAsync(g) : api.post<IcDenetimCevabi>(`${UC}/${String(kayit.id)}/duzenle`, { ...g, surum } satisfies IcDenetimDuzenleGovdesi);
    },
    basarili: kaydedildi,
    hataIletisi: 'Denetim kaydedilemedi.',
  });
  const v = form.degerler;
  // Süren denetimin bölümü, soruları ve tarihi değişmez.
  const suruyor = kayit?.durum === 'suruyor';
  const secenek = (l: readonly { deger: string; baslik: string }[], secili: { deger: string; baslik: string } | null) =>
    (secili === null || l.some((x) => x.deger === secili.deger) ? [...l] : [...l, secili]);
  const bolumSec = (no: string) => {
    const denetci = denetciSecenekleri(liste.denetciler, no).some((k) => k.deger === v.denetciId) ? v.denetciId : '';
    form.degistir({ departmanNo: no, listeId: listeOner(liste.listeler, no) || v.listeId, denetciId: denetci });
  };
  if (kayit === null && liste.listeler.length === 0) {
    return (
      <Pencere acik kapat={kapat} baslik="Denetim planla" alt={<Dugme tur="birincil" simge="list" onClick={() => { kapat(); d.git('soru'); }}>Soru listelerini aç</Dugme>}>
        <Bant ton="uyari">Yayımlanmış soru listesi yok. Önce soruları yazıp yayımlayın.</Bant>
      </Pencere>
    );
  }
  return (
    <FormPenceresi
      acik kapat={kapat} form={form} baslik={kayit === null ? 'Denetim planla' : suruyor ? 'Denetçiyi değiştir' : 'Planı düzenle'}
      {...(yenile ? { yenile: () => { void yenile().then((k) => { if (k) { surumYaz(k.surum); form.sifirla(ilk(k)); } }); } } : {})}
    >
      {!suruyor && (
        <>
          <Secim
            etiket="Bölüm" required bosSecenek="Seçiniz" {...form.alan('departmanNo')} onChange={(e) => { bolumSec(e.target.value); }}
            secenekler={secenek(liste.departmanlar.map((x) => ({ deger: String(x.no), baslik: x.ad })), kayit && { deger: String(kayit.departman.no), baslik: kayit.departman.ad })}
          />
          <Secim
            etiket="Soru listesi" required bosSecenek="Seçiniz" {...form.alan('listeId')}
            secenekler={secenek(liste.listeler.map((x) => ({ deger: String(x.id), baslik: x.ad })), kayit && { deger: String(kayit.liste.id), baslik: kayit.liste.ad })}
          />
        </>
      )}
      <Secim
        etiket="Denetçi" required bosSecenek="Seçiniz" ipucu="Denetlenen bölümün kendi çalışanı listede çıkmaz." {...form.alan('denetciId')}
        secenekler={denetciSecenekleri(liste.denetciler, v.departmanNo)}
      />
      {!suruyor && <Girdi etiket="Plan tarihi" type="date" required {...form.alan('planTarihi')} />}
    </FormPenceresi>
  );
}

function IptalPenceresi({ kapat, kayit, kaydedildi }: { kapat: () => void; kayit: IcDenetimCevabi; kaydedildi: (d: IcDenetimCevabi) => void }) {
  const form = useForm<{ neden: string }, IcDenetimCevabi>({
    ilk: { neden: '' },
    dogrula: (x): AlanHatalari => (x.neden.trim() === '' ? { neden: 'İptal nedenini yazın.' } : {}),
    kaydet: (x) => api.post<IcDenetimCevabi>(`${UC}/${String(kayit.id)}/iptal`, { neden: x.neden.trim(), surum: kayit.surum } satisfies IcDenetimIptalGovdesi),
    basarili: kaydedildi,
    hataIletisi: 'Denetim iptal edilemedi.',
  });
  return (
    <FormPenceresi acik kapat={kapat} baslik={`${kayit.no} iptal edilsin mi?`} form={form} kaydetMetni="Denetimi iptal et">
      <p>İptal geri alınamaz. Yazılmış cevaplar okunur kalır.</p>
      <CokSatir etiket="İptal nedeni" required maxLength={500} {...form.alan('neden')} />
    </FormPenceresi>
  );
}

function DenetimAyrintisi({ id, geri, liste }: { id: number; geri: () => void; liste: IcDenetimlerCevabi }) {
  const { yetki } = useDenetim();
  const firma = useKurumAdi() ?? '';
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [pencere, pencereYaz] = useState<'duzenle' | 'iptal' | null>(null);
  const sorgu = useQuery({ queryKey: [...ANAHTAR, id], queryFn: () => api.get<IcDenetimCevabi>(`${UC}/${String(id)}`) });
  const yazildi = (d: IcDenetimCevabi) => {
    istemci.setQueryData([...ANAHTAR, id], d);
    listeyiTazele(istemci);
  };
  const yenile = async () => { const s = await sorgu.refetch(); return s.isError ? undefined : s.data; };
  const baslat = useTekGonderim<number, IcDenetimCevabi>({
    mutationFn: (surum) => api.post(`${UC}/${String(id)}/baslat`, { surum }), onSuccess: yazildi,
    onError: (e) => { bildir('hata', hataIletisi(e, 'Denetim başlatılamadı.')); void sorgu.refetch(); },
  });

  // Yenileme hatası açık denetimi ekrandan almaz: yazılan cevap bileşenle birlikte giderdi.
  if (sorgu.data === undefined) {
    return sorgu.isError
      ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Denetim alınamadı.')} yenile={() => { void sorgu.refetch(); }} />
      : <DurumKutusu durum="yukleniyor" />;
  }
  const d = sorgu.data;
  const yazar = yetki.denetimYazabilir && d.yazmaEngeli === null;
  const acik = d.durum === 'planli' || d.durum === 'suruyor';
  const rozet = denetimRozeti(d, liste.bugun);
  const kaydedildi = (ileti: string) => (x: IcDenetimCevabi) => { yazildi(x); pencereYaz(null); bildir('tamam', ileti); };
  // Süren denetimin denetçisini ve iptalini denetlenen bölümün kişisi değiştiremez.
  const islemler = (yazar || (d.durum === 'planli' && yetki.denetimYazabilir)) && acik && (
    <div className="tc-dhv-dugmeler">
      {d.durum === 'planli' && yazar && <Dugme tur="birincil" simge="play" yukleniyor={baslat.isPending} onClick={() => { baslat.mutate(d.surum); }}>Başlat</Dugme>}
      <Dugme simge="edit" onClick={() => { pencereYaz('duzenle'); }}>{d.durum === 'planli' ? 'Planı düzenle' : 'Denetçiyi değiştir'}</Dugme>
      <Dugme tur="tehlike" simge="x" onClick={() => { pencereYaz('iptal'); }}>İptal et</Dugme>
    </div>
  );
  return (
    <>
      <Kart
        baslik={`${d.departman.ad} denetimi`} baslikEki={<Rozet ton={rozet.ton}>{rozet.metin}</Rozet>}
        sag={<Dugme simge="chev-left" onClick={geri}>{d.durum === 'suruyor' && yazar ? 'Ara ver' : 'Denetimlere dön'}</Dugme>}
      >
        <div className="tc-dhv-icerik">
          <p className="tc-dhv-not">
            {[d.no, d.liste.ad, `Denetçi: ${d.denetci.ad}`, d.baslama ? `Başladı: ${gunMetni(d.baslama)}` : `Plan: ${gunMetni(d.planTarihi)}`,
              ...(d.bitis && d.bitiren ? [`Bitiren: ${d.bitiren.ad}, ${gunMetni(d.bitis)}`] : [])].join(' · ')}
          </p>
          {d.iptal && <Bant ton="uyari">{`${d.iptal.kisi.ad} ${gunMetni(d.iptal.zaman)} tarihinde iptal etti: ${d.iptal.neden}`}</Bant>}
          {acik && yetki.denetimYazabilir && d.yazmaEngeli !== null && <Bant ton="bilgi">{d.yazmaEngeli}</Bant>}
          {d.durum === 'planli' && islemler}
          {d.durum === 'bitti' && (
            <div className="tc-dhv-dugmeler">
              <Dugme simge="printer" onClick={() => { yazdir(htmlUret(<Rapor d={d} firma={firma} />), `${d.no} iç denetim raporu`); }}>Raporu yazdır</Dugme>
            </div>
          )}
        </div>
      </Kart>
      {d.durum !== 'planli' && <Yurutme d={d} bugun={liste.bugun} yazar={yazar} yazildi={yazildi} yenile={yenile} />}
      {/* Sürerken soru öndedir; seyrek işler en altta durur. */}
      {d.durum === 'suruyor' && islemler && <Kart baslik="Denetim işlemleri">{islemler}</Kart>}
      {pencere === 'duzenle' && <PlanPenceresi kapat={() => { pencereYaz(null); }} kayit={d} liste={liste} kaydedildi={kaydedildi('Kaydedildi')} yenile={yenile} />}
      {pencere === 'iptal' && <IptalPenceresi kapat={() => { pencereYaz(null); }} kayit={d} kaydedildi={kaydedildi('Denetim iptal edildi')} />}
    </>
  );
}

function Satir({ d, bugun, ac, baslat }: { d: IcDenetimSatiri; bugun: string; ac: () => void; baslat: (() => void) | null }) {
  const eylem = d.durum === 'planli' ? 'Başlat' : hepsiCevapli(d) ? 'Gözden geçir' : 'Sürdür';
  const rozet = denetimRozeti(d, bugun);
  return (
    <li>
      <button type="button" className="tc-dhv-satir" onClick={ac}>
        <span className="tc-dhv-ad"><b>{d.departman.ad}</b><small>{`${d.no} · ${gunMetni(d.planTarihi)} · Denetçi: ${d.denetci.ad}`}</small></span>
        <Rozet ton={rozet.ton}>{rozet.metin}</Rozet>
        <Simge ad="chev-right" boyut="k" />
      </button>
      {baslat && <Dugme tur="birincil" simge="play" aria-label={`${d.departman.ad} denetimini ${eylem.toLocaleLowerCase('tr-TR')}`} onClick={baslat}>{eylem}</Dugme>}
    </li>
  );
}

export function IcDenetimler() {
  const { yetki, profil, git } = useDenetim();
  const { data: ben } = useOturum();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  // Açık denetim adreste durur: tarayıcının geri tuşu listeye döner, bağlantı paylaşılır.
  const [adres, adresYaz] = useSearchParams();
  const ac = (id: number | null) => { adresYaz(id === null ? {} : { denetim: String(id) }); };
  const [yeni, yeniYaz] = useState(false);
  const sorgu = useQuery({ queryKey: ANAHTAR, queryFn: () => api.get<IcDenetimlerCevabi>(UC) });
  const baslat = useTekGonderim<IcDenetimSatiri, IcDenetimCevabi>({
    mutationFn: (d) => api.post(`${UC}/${String(d.id)}/baslat`, { surum: d.surum }),
    onSuccess: (d) => { istemci.setQueryData([...ANAHTAR, d.id], d); listeyiTazele(istemci); ac(d.id); },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Denetim başlatılamadı.')); void sorgu.refetch(); },
  });

  if (sorgu.data === undefined) {
    return sorgu.isError
      ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Denetimler alınamadı.')} yenile={() => { void sorgu.refetch(); }} />
      : <DurumKutusu durum="yukleniyor" />;
  }
  const liste = sorgu.data;
  // Kalite'deki DÖF denetimin yalnız numarasını bilir; adres kimlikle de numarayla da açar.
  const aranan = adres.get('denetim') ?? '';
  const secili = /^[1-9]\d{0,8}$/.test(aranan) ? Number(aranan) : liste.denetimler.find((d) => d.no === aranan)?.id ?? null;
  if (secili !== null) return <div className="tc-dhv"><DenetimAyrintisi key={secili} id={secili} geri={() => { ac(null); }} liste={liste} /></div>;
  // Kişi kendi bölümünü yürütemez; satırda başlatma düğmesi çıkmaz, ayrıntıda nedeni yazar.
  const kendiBolumum = liste.denetciler.find((k) => k.id === ben?.id)?.departmanNo ?? null;
  const { siradaki, kapanan } = ayir(liste.denetimler);
  const eskiYarim = profil.ic.runs.filter((r) => !r.done).length;
  return (
    <div className="tc-dhv">
      {eskiYarim > 0 && (
        <Bant ton="uyari" eylem={<Dugme simge="layers" onClick={() => { git('icd'); }}>Eski kaydı aç</Dugme>}>
          {`Eski kayıtta bitmemiş ${String(eskiYarim)} iç denetim var; orada artık sürdürülemez.${yetki.denetimYazabilir ? ' Gerekiyorsa buradan yeniden planlayın.' : ''}`}
        </Bant>
      )}
      <YillikPlan />
      <Kart baslik="Sıradaki denetimler" sag={yetki.denetimYazabilir && <Dugme tur="birincil" simge="plus" onClick={() => { yeniYaz(true); }}>Denetim planla</Dugme>}>
        {siradaki.length === 0 ? <p>Planlı ya da süren denetim yok.</p> : (
          <ul className="tc-dhv-liste" aria-label="Sıradaki denetimler">
            {siradaki.map((d) => (
              <Satir
                key={d.id} d={d} bugun={liste.bugun} ac={() => { ac(d.id); }}
                baslat={yetki.denetimYazabilir && d.departman.no !== kendiBolumum ? () => { if (d.durum === 'planli') baslat.mutate(d); else ac(d.id); } : null}
              />
            ))}
          </ul>
        )}
      </Kart>
      {kapanan.length > 0 && (
        <Kart baslik="Biten ve iptal edilenler">
          <ul className="tc-dhv-liste" aria-label="Biten ve iptal edilenler">
            {kapanan.map((d) => <Satir key={d.id} d={d} bugun={liste.bugun} ac={() => { ac(d.id); }} baslat={null} />)}
          </ul>
        </Kart>
      )}
      <Kademeler denetciler={liste.denetciler} />
      {yeni && (
        <PlanPenceresi
          kapat={() => { yeniYaz(false); }} kayit={null} liste={liste}
          kaydedildi={(d) => { yeniYaz(false); bildir('tamam', `${d.no} planlandı`); listeyiTazele(istemci); }}
        />
      )}
    </div>
  );
}
