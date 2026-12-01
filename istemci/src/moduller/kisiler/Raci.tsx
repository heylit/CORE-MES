import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  RaciCevabi, RaciFaaliyeti, RaciFaaliyetGovdesi, RaciFaaliyetGuncelleGovdesi, RaciHarfi, RaciKaydetGovdesi, RaciSureci,
} from '#paylasilan/sozlesme/kisiler.ts';
import type { IsMerkezleriCevabi, IstasyonlarCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { grupAdi, islemAdi, islemGrubu } from '#paylasilan/islem-adlari.ts';
import {
  AramaliSecim, Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, Pencere, Rozet, Secim, Simge, useBildirim,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import {
  RACI_EN_COK_ISLEM, RACI_ONERILEN, RACI_SIRASI, SUREC_ADLARI, ayniMi, eksikMetni, harfsizMetni, islemSecenekleri, kapsamAyristir, kapsamDegeri, raciEksikleri,
  sonrakiHarf, uyumMetni, uyumsuzlukHaritasi, type Kapsam, type TaslakHarf,
} from './raci.ts';
import './raci.css';

const HARF_ADI: Record<RaciHarfi, string> = { R: 'Yapan', A: 'Onaylayan', C: 'Danışılan', I: 'Bilgilendirilen' };
const KISI_GOSTER = 3;

// yetkisiz: harf var, rolün faaliyete bağlı sistem yetkilerinden hiçbiri yok; harfsiz: yetkisi var, harfi yok (4100 a).
type Uyum = 'yetkisiz' | 'harfsiz' | undefined;
const UYUM_ADI: Record<'yetkisiz' | 'harfsiz', string> = { yetkisiz: 'rolün bu işin sistem yetkisi yok', harfsiz: 'rolün sistem yetkisi var, harfi yok' };

function HarfKutusu({ harf, ozel, etiket, uyum, tikla }: { harf: RaciHarfi | null; ozel: boolean; etiket: string; uyum?: Uyum; tikla?: () => void }) {
  const sinif = `tc-raci-harf${harf ? ` tc-raci-${harf}` : ' tc-raci-bos'}${ozel ? ' tc-raci-ozel' : ''}${uyum ? ` tc-raci-${uyum}` : ''}`;
  const ad = `${etiket}: ${harf ? HARF_ADI[harf] : 'boş'}${ozel ? ', bu kapsama özel' : ''}${uyum ? `, ${UYUM_ADI[uyum]}` : ''}`;
  if (!tikla) return <span className={sinif} aria-label={ad} title={ad}>{harf ?? '·'}</span>;
  return <button type="button" className={sinif} aria-label={ad} title={ad} onClick={tikla}>{harf ?? '·'}</button>;
}

function FaaliyetPenceresi({ kayit, kapat }: { kayit: RaciFaaliyeti | 'yeni' | null; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const mevcut = kayit !== 'yeni' && kayit !== null ? kayit : null;
  const [surec, surecYaz] = useState<RaciSureci>(mevcut?.surec ?? 'uretim');
  const [ad, adYaz] = useState(mevcut?.ad ?? '');
  const [aciklama, aciklamaYaz] = useState(mevcut?.aciklama ?? '');
  const [aktif, aktifYaz] = useState(mevcut?.aktif ?? true);
  const [islemler, islemlerYaz] = useState<string[]>(mevcut?.islemler ?? []);
  const kaydet = useMutation({
    mutationFn: () => mevcut
      ? api.post<RaciFaaliyeti>(`/raci/faaliyetler/${mevcut.id}/guncelle`, { surec, ad, aciklama: aciklama || null, sira: mevcut.sira, aktif, surum: mevcut.surum, islemler } satisfies RaciFaaliyetGuncelleGovdesi)
      : api.post<RaciFaaliyeti>('/raci/faaliyetler', { surec, ad, aciklama: aciklama || null, islemler } satisfies RaciFaaliyetGovdesi),
    onSuccess: () => {
      void istemci.invalidateQueries({ queryKey: ['kisiler', 'raci'] });
      bildir('tamam', mevcut ? 'Faaliyet güncellendi.' : 'Faaliyet eklendi.');
      kapat();
    },
  });
  const gonder = (o: FormEvent) => { o.preventDefault(); kaydet.mutate(); };
  return (
    <Pencere acik={kayit !== null} kapat={kapat} baslik={mevcut ? 'Faaliyeti düzenle' : 'Faaliyet ekle'}>
      <form className="tc-raci-form" onSubmit={gonder}>
        <Secim etiket="Süreç" value={surec} onChange={(o) => surecYaz(o.target.value as RaciSureci)}
          secenekler={RACI_SIRASI.map((s) => ({ deger: s, baslik: SUREC_ADLARI[s] }))} />
        <Girdi etiket="Faaliyet" required maxLength={120} value={ad} onChange={(o) => adYaz(o.target.value)} placeholder="Örnek: İlk parça onayı" />
        <Girdi etiket="Açıklama" maxLength={200} value={aciklama} onChange={(o) => aciklamaYaz(o.target.value)} placeholder="Hangi sayfada, ne zaman" />
        <div className="tc-raci-yetki">
          <div className="tc-alan">
            <span className="tc-alan-etiket" aria-hidden="true">Bağlı sistem yetkileri</span>
            <AramaliSecim etiket="Bağlı sistem yetkileri" secenekler={islemSecenekleri(islemler)} deger="" yerTutucu="Yetki ekle"
              disabled={islemler.length >= RACI_EN_COK_ISLEM} sec={(i) => { if (i) islemlerYaz((l) => [...l, i]); }} />
            <p className="tc-alan-alt">R ya da A verilen rolde bu yetkilerden en az biri olmalı; yalnız karşılaştırmadır, yetki vermez. Uyumsuzluk işaretlerini rolleri yöneten görür.</p>
          </div>
          {islemler.length > 0 && (
            <ul className="tc-raci-yetkiler" aria-label="Seçili yetkiler">
              {islemler.map((i) => (
                <li key={i}>
                  <span>{islemAdi(i)}<small>{grupAdi(islemGrubu(i))}</small></span>
                  <button type="button" className="tc-raci-yetki-sil" aria-label={`${islemAdi(i)} bağını kaldır`} title="Bağı kaldır"
                    onClick={() => islemlerYaz((l) => l.filter((x) => x !== i))}><Simge ad="x" boyut="k" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {mevcut && <IsaretKutusu etiket="Kullanımda" checked={aktif} onChange={(o) => aktifYaz(o.target.checked)} />}
        {kaydet.isError && <p role="alert" className="tc-raci-hata">{hataIletisi(kaydet.error, 'Kaydedilemedi.')}</p>}
        <div className="tc-raci-form-alt">
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" type="submit" simge="check" yukleniyor={kaydet.isPending}>Kaydet</Dugme>
        </div>
      </form>
    </Pencere>
  );
}

export function Raci() {
  const oturum = useOturum();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const yazabilir = oturum.data?.islemler.includes('kisiler.raci-yaz') ?? false;
  const [kapsam, kapsamYaz] = useState<Kapsam>({ isMerkeziId: null, istasyonId: null });
  const [surec, surecYaz] = useState<RaciSureci | ''>('');
  const [pasifler, pasiflerYaz] = useState(false);
  const [ekRoller, ekRollerYaz] = useState<number[]>([]);
  const [taslak, taslakYaz] = useState<Map<string, TaslakHarf>>(new Map());
  const [pencere, pencereYaz] = useState<RaciFaaliyeti | 'yeni' | null>(null);
  const kapsamli = kapsam.isMerkeziId !== null || kapsam.istasyonId !== null;

  const veri = useQuery({ queryKey: anahtarlar.raci(kapsam.isMerkeziId, kapsam.istasyonId), queryFn: () => api.get<RaciCevabi>(`/raci${kapsamDegeri(kapsam, true)}`) });
  const tesis = useQuery({ queryKey: anahtarlar.raci(null, null), queryFn: () => api.get<RaciCevabi>('/raci'), enabled: kapsamli });
  // İstasyonları göremeyen kişi yalnız tesis matrisini görür; kapsam seçicisi boş kalır.
  const kapsamlar = useQuery({
    queryKey: anahtarlar.raciKapsamlari,
    queryFn: async () => {
      const [m, i] = await Promise.all([api.get<IsMerkezleriCevabi>('/is-merkezleri'), api.get<IstasyonlarCevabi>('/istasyonlar')]);
      return { merkezler: m.isMerkezleri.filter((x) => x.aktif), istasyonlar: i.istasyonlar.filter((x) => x.aktif) };
    },
    retry: false,
  });

  const kaydet = useMutation({
    mutationFn: (degisiklikler: RaciKaydetGovdesi['degisiklikler']) =>
      api.post<RaciCevabi>('/raci/kaydet', { isMerkeziId: kapsam.isMerkeziId, istasyonId: kapsam.istasyonId, degisiklikler } satisfies RaciKaydetGovdesi),
    onSuccess: (cevap) => {
      istemci.setQueryData(anahtarlar.raci(kapsam.isMerkeziId, kapsam.istasyonId), cevap);
      if (!kapsamli) void istemci.invalidateQueries({ queryKey: ['kisiler', 'raci'] });
      taslakYaz(new Map());
      bildir('tamam', 'Sorumluluk matrisi kaydedildi.');
    },
  });
  const ekle = useMutation({
    mutationFn: async () => { for (const f of RACI_ONERILEN) await api.post<RaciFaaliyeti>('/raci/faaliyetler', f satisfies RaciFaaliyetGovdesi); },
    onSettled: () => void istemci.invalidateQueries({ queryKey: ['kisiler', 'raci'] }),
  });

  const m = veri.data;
  const hucre = useMemo(() => new Map((m?.hucreler ?? []).map((h) => [`${h.faaliyetId}:${h.rolId}`, h])), [m]);
  const tesisHarfi = useMemo(() => new Map((kapsamli ? tesis.data?.hucreler ?? [] : m?.hucreler ?? []).map((h) => [`${h.faaliyetId}:${h.rolId}`, h.harf])), [kapsamli, tesis.data, m]);
  if (veri.isPending) return <Kart><DurumKutusu durum="yukleniyor" /></Kart>;
  if (veri.isError || !m) return <Kart><DurumKutusu durum="hata" yenile={() => void veri.refetch()} /></Kart>;

  const etkin = (anahtar: string): { harf: RaciHarfi | null; ozel: boolean } => {
    const t = taslak.get(anahtar);
    if (t !== undefined) {
      if (t === null) return { harf: kapsamli ? tesisHarfi.get(anahtar) ?? null : null, ozel: false };
      return t === '-' ? { harf: null, ozel: true } : { harf: t, ozel: kapsamli };
    }
    const h = hucre.get(anahtar);
    return { harf: h?.harf ?? null, ozel: h?.kaynak === 'kapsam' };
  };
  const faaliyetler = m.faaliyetler.filter((f) => (pasifler || f.aktif) && (surec === '' || f.surec === surec));
  const doluRoller = new Set([...m.hucreler.filter((h) => h.harf !== null).map((h) => h.rolId), ...[...taslak.keys()].map((k) => Number(k.split(':')[1]))]);
  const roller = m.roller.filter((r) => doluRoller.has(r.id) || ekRoller.includes(r.id));
  const eklenebilir = m.roller.filter((r) => !roller.includes(r));
  const satirHarfleri = (f: RaciFaaliyeti) => roller.map((r) => etkin(`${f.id}:${r.id}`).harf);
  const eksikler = roller.length === 0 ? new Set<string>() : raciEksikleri(faaliyetler.filter((f) => f.aktif).map((f) => ({ ad: f.ad, harfler: satirHarfleri(f) })));
  const ozelSayisi = m.hucreler.filter((h) => h.kaynak === 'kapsam').length;
  // null: kişi rolleri yönetmez; rolün işlemlerini ele veren işaretler ona gösterilmez (kart #586, Risk 4100 D1).
  const uyumVar = m.uyumsuzluklar !== null;
  const uyum = uyumsuzlukHaritasi(m.uyumsuzluklar ?? []);
  const gorunenFaaliyet = new Set(faaliyetler.filter((f) => f.aktif).map((f) => f.id));
  const gorunenUyum = (m.uyumsuzluklar ?? []).filter((u) => gorunenFaaliyet.has(u.faaliyetId));
  const uyumUyarisi = uyumVar && uyumMetni(
    gorunenUyum.filter((u) => u.tur === 'yetkisiz').length,
    gorunenUyum.filter((u) => u.tur === 'harfsiz').length,
    faaliyetler.filter((f) => f.aktif && f.islemler.length === 0).length,
  );
  const rolAdi = new Map(m.roller.map((r) => [r.id, r.ad]));
  // Sütunu olmayan rol de yetkisiyle görünmeli: harfsiz roller satırda adıyla yazılır.
  const harfsizRoller = (f: RaciFaaliyeti) => gorunenUyum.filter((u) => u.faaliyetId === f.id && u.tur === 'harfsiz').map((u) => rolAdi.get(u.rolId) ?? '');
  const tikla = (f: RaciFaaliyeti, rolId: number) => () => {
    const anahtar = `${f.id}:${rolId}`;
    const simdi = etkin(anahtar);
    const yeni = sonrakiHarf(simdi.harf, kapsamli, tesisHarfi.get(anahtar) ?? null);
    taslakYaz((o) => {
      const s = new Map(o);
      // Kayıtlı hâline dönen hücre değişiklik sayılmaz; sayaç ve istek yalnız gerçek farkı taşır.
      if (ayniMi(hucre.get(anahtar), yeni, kapsamli)) s.delete(anahtar); else s.set(anahtar, yeni);
      return s;
    });
  };
  const taslakGonder = () => kaydet.mutate([...taslak].map(([k, harf]) => {
    const [faaliyetId, rolId] = k.split(':').map(Number) as [number, number];
    return { faaliyetId, rolId, harf };
  }));
  const tesiseDon = () => kaydet.mutate(m.hucreler.filter((h) => h.kaynak === 'kapsam').map((h) => ({ faaliyetId: h.faaliyetId, rolId: h.rolId, harf: null })));
  const kapsamSecenekleri = [
    { deger: '', baslik: 'Tesis geneli' },
    ...(kapsamlar.data?.merkezler ?? []).map((x) => ({ deger: `m${x.id}`, baslik: `İş merkezi: ${x.kod} ${x.ad}` })),
    ...(kapsamlar.data?.istasyonlar ?? []).map((x) => ({ deger: `i${x.id}`, baslik: `İstasyon: ${x.kod} ${x.ad}` })),
  ];

  return (
    <Kart>
      <div className="tc-raci" role="region" aria-label="Sorumluluk matrisi">
        <div className="tc-raci-ust">
          <span className="tc-raci-not"><Simge ad="help" boyut="k" /> Bilgi amaçlıdır; kimsenin yetkisini değiştirmez.</span>
        </div>
        <div className="tc-raci-arac">
          <Secim etiket="Kapsam" value={kapsamDegeri(kapsam, false)} secenekler={kapsamSecenekleri}
            disabled={taslak.size > 0} onChange={(o) => kapsamYaz(kapsamAyristir(o.target.value))} />
          <Secim etiket="Süreç" value={surec} bosSecenek="Hepsi" secenekler={RACI_SIRASI.map((s) => ({ deger: s, baslik: SUREC_ADLARI[s] }))}
            onChange={(o) => surecYaz(o.target.value as RaciSureci | '')} />
          {eklenebilir.length > 0 && (
            <Secim etiket="Rol sütunu ekle" value="" bosSecenek="Rol seçin" secenekler={eklenebilir.map((r) => ({ deger: String(r.id), baslik: r.ad }))}
              onChange={(o) => { if (o.target.value) ekRollerYaz((l) => [...l, Number(o.target.value)]); }} />
          )}
          <IsaretKutusu etiket="Pasifler" checked={pasifler} onChange={(o) => pasiflerYaz(o.target.checked)} />
          {yazabilir && <Dugme simge="plus" onClick={() => pencereYaz('yeni')}>Faaliyet ekle</Dugme>}
          {kapsamli && ozelSayisi > 0 && <Rozet ton="pasif">{ozelSayisi} hücre tesisten farklı</Rozet>}
        </div>
        <p className="tc-raci-lejant">
          {(['R', 'A', 'C', 'I'] as const).map((h) => <span key={h}><HarfKutusu harf={h} ozel={false} etiket={h} /> {HARF_ADI[h]}{h === 'A' ? ' (tek)' : ''}</span>)}
          {kapsamli && <span><HarfKutusu harf="R" ozel etiket="Özel" /> Bu kapsama özel</span>}
          {uyumVar && <span><HarfKutusu harf="R" ozel={false} uyum="yetkisiz" etiket="Yetkisiz" /> Sistem yetkisi yok</span>}
        </p>
        {yazabilir && m.faaliyetler.length > 0 && roller.length === 0 ? (
          <p className="tc-raci-ipucu" role="status">Henüz rol sütunu yok. "Rol sütunu ekle" ile rolleri seçin; sonra hücrelere harf verin.</p>
        ) : yazabilir && (
          <p className="tc-raci-ipucu">
            <span className="tc-raci-uzun">Hücreye dokununca R, A, C, I ve boş sırayla döner; değişiklikler Kaydet ile yazılır.{kapsamli ? ' Kapsamda yalnız tesisten farklı hücre saklanır.' : ''}</span>
            <span className="tc-raci-kisa" aria-hidden="true">Dokunun: harf döner, Kaydet ile yazılır.</span>
          </p>
        )}

        {m.faaliyetler.length === 0 ? (
          <DurumKutusu durum="bos" mesaj="Henüz faaliyet yok. Faaliyetler süreçlere göre bir kez yazılır; harfler rollere verilir.">
            {yazabilir && <Dugme tur="birincil" simge="list" yukleniyor={ekle.isPending} onClick={() => ekle.mutate()}>Önerilen listeyi ekle ({RACI_ONERILEN.length})</Dugme>}
          </DurumKutusu>
        ) : roller.length === 0 && !yazabilir ? (
          <DurumKutusu durum="bos" mesaj="Bu kapsamda henüz harf verilmemiş." />
        ) : (
          <div className="tc-raci-kap">
            <table className="tc-raci-tablo" aria-label="Sorumluluk matrisi" aria-busy={kaydet.isPending}>
              <thead>
                <tr>
                  <th scope="col" className="tc-raci-ilk">Faaliyet</th>
                  {roller.map((r) => <th key={r.id} scope="col">{r.ad}<small>{r.kisiler.length} kişi</small></th>)}
                </tr>
              </thead>
              <tbody>
                {RACI_SIRASI.map((s) => {
                  const grup = faaliyetler.filter((f) => f.surec === s);
                  if (grup.length === 0) return null;
                  return [
                    <tr key={s} className="tc-raci-grup"><th scope="rowgroup" colSpan={roller.length + 1}><span>{SUREC_ADLARI[s]}</span></th></tr>,
                    ...grup.map((f) => {
                      const eksik = f.aktif && eksikler.has(f.ad);
                      return (
                        <tr key={f.id} className={`${eksik ? 'tc-raci-eksik' : ''}${f.aktif ? '' : ' tc-raci-pasif'}`}>
                          <th scope="row" className="tc-raci-ilk">
                            {yazabilir ? <button type="button" className="tc-raci-ad" onClick={() => pencereYaz(f)}>{f.ad}</button> : <span>{f.ad}</span>}
                            {f.aciklama && <small>{f.aciklama}</small>}
                            {f.aktif && harfsizRoller(f).length > 0 && <small className="tc-raci-harfsiz-not" title={harfsizRoller(f).join(', ')}>{harfsizMetni(harfsizRoller(f))}</small>}
                          </th>
                          {roller.map((r) => {
                            const anahtar = `${f.id}:${r.id}`;
                            const e = etkin(anahtar);
                            const u = f.aktif && !taslak.has(anahtar) ? uyum.get(anahtar) : undefined;
                            return <td key={r.id}><HarfKutusu harf={e.harf} ozel={kapsamli && e.ozel} uyum={u} etiket={`${f.ad}, ${r.ad}`} {...(yazabilir ? { tikla: tikla(f, r.id) } : {})} /></td>;
                          })}
                        </tr>
                      );
                    }),
                  ];
                })}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" className="tc-raci-ilk">Kişiler<small>Rolden</small></th>
                  {roller.map((r) => (
                    <td key={r.id}><span className="tc-raci-kisiler">
                      {r.kisiler.slice(0, KISI_GOSTER).map((k) => <span key={k.id} className="tc-raci-kisi">{k.ad}</span>)}
                      {r.kisiler.length > KISI_GOSTER && <span className="tc-raci-kisi" title={r.kisiler.slice(KISI_GOSTER).map((k) => k.ad).join(', ')}>+{r.kisiler.length - KISI_GOSTER}</span>}
                    </span></td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {eksikler.size > 0 && (
          <p className="tc-raci-uyari" role="status"><Simge ad="alert" boyut="k" />
            <span>{eksikMetni([...eksikler])}</span>
          </p>
        )}
        {uyumUyarisi && (
          <p className="tc-raci-uyari" role="status"><Simge ad="alert" boyut="k" />
            <span>{uyumUyarisi}{yazabilir ? ' Bağı faaliyetin adına dokunarak düzenleyin; yetkiler Sistem Ayarları > Yetkiler\'de verilir.' : ''}</span>
          </p>
        )}
        {kaydet.isError && <p role="alert" className="tc-raci-hata">{hataIletisi(kaydet.error, 'Kaydedilemedi.')}</p>}
        {yazabilir && (taslak.size > 0 || (kapsamli && ozelSayisi > 0)) && (
          <div className="tc-raci-alt">
            {kapsamli && ozelSayisi > 0 && taslak.size === 0 && <Dugme simge="rotate" yukleniyor={kaydet.isPending} onClick={tesiseDon}>Tesis matrisine döndür</Dugme>}
            {taslak.size > 0 && <Dugme onClick={() => taslakYaz(new Map())}>Vazgeç</Dugme>}
            {taslak.size > 0 && <Dugme tur="birincil" simge="check" yukleniyor={kaydet.isPending} onClick={taslakGonder}>Kaydet ({taslak.size})</Dugme>}
          </div>
        )}
      </div>
      {pencere !== null && <FaaliyetPenceresi key={pencere === 'yeni' ? 'yeni' : pencere.id} kayit={pencere} kapat={() => pencereYaz(null)} />}
    </Kart>
  );
}
