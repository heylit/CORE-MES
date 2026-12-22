import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isHatalari, isUyarilari, revizyonFarklari } from '#paylasilan/imza-yetkisi-denetim.ts';
import type { ImzaRevizyonu, ImzaTaslakCevabi, ImzaYayimGovdesi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { Bant, CokSatir, Dugme, Girdi, Pencere } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { tekrarKorumaliGonder } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarOku, type useTaslakYazma } from './yazma.ts';

const bosNull = (m: string): string | null => (m.trim() === '' ? null : m.trim());

export function BelgeFormu({ taslak, yazma, kapat, bitti }: { taslak: ImzaRevizyonu; yazma: ReturnType<typeof useTaslakYazma>; kapat: () => void; bitti: (ileti: string) => void }) {
  const [anahtar] = useState(() => anahtarOku(taslak));
  const form = useForm({
    ilk: { belgeNo: taslak.belgeNo ?? '', belgeAdi: taslak.belgeAdi ?? '', belgeSahibi: taslak.belgeSahibi ?? '', kurallar: taslak.kurallar },
    kaydet: (d) => yazma.belgeYaz(anahtar, {
      belgeNo: bosNull(d.belgeNo), belgeAdi: bosNull(d.belgeAdi), belgeSahibi: bosNull(d.belgeSahibi), kurallar: d.kurallar.map((k) => k.trim()).filter((k) => k !== ''),
    }),
    basarili: () => { bitti('Taslağa kaydedildi.'); },
    hataIletisi: 'Belge bilgileri kaydedilemedi.',
  });
  const { kurallar } = form.degerler;
  return (
    <Pencere
      acik kapat={kapat} tur="yan" baslik="Belge ve kurallar"
      alt={<><Dugme onClick={kapat}>Vazgeç</Dugme><Dugme tur="birincil" simge="check" yukleniyor={form.gonderiliyor} onClick={() => { form.gonder(); }}>Taslağa kaydet</Dugme></>}
    >
      <div className="iy-form">
        {form.genelHata !== null && <Bant ton="hata">{form.genelHata}</Bant>}
        <div className="tc-form">
          <Girdi etiket="Belge no" maxLength={60} {...form.alan('belgeNo')} />
          <Girdi etiket="Belge adı" maxLength={120} {...form.alan('belgeAdi')} />
          <Girdi etiket="Belge sahibi" maxLength={120} {...form.alan('belgeSahibi')} />
        </div>
        <section className="iy-form">
          <h3>Kurallar</h3>
          <p className="iy-ipucu">Yalnız yazı değişir. Hesabı etkileyen kurallar (vekilin yarı limiti, 30 günlük toplam, üst role gitme) yazılımda sabittir.</p>
          {kurallar.map((k, sira) => (
            <CokSatir
              key={sira} etiket={`Kural ${String(sira + 1)}`} rows={2} maxLength={500} value={k} hata={form.hata(`kurallar.${String(sira)}`)}
              onChange={(o) => { form.degistir({ kurallar: kurallar.map((x, i) => (i === sira ? o.target.value : x)) }); }}
            />
          ))}
          <div><Dugme simge="plus" disabled={kurallar.length >= 30} onClick={() => { form.degistir({ kurallar: [...kurallar, ''] }); }}>Kural ekle</Dugme></div>
          {kurallar.length > 0 && <p className="iy-ipucu">Metni boşaltılan kural kayıtta çıkar.</p>}
        </section>
      </div>
    </Pencere>
  );
}

export function YayimPenceresi({ taslak, onceki, kapat, bitti }: { taslak: ImzaRevizyonu; onceki: ImzaRevizyonu | null; kapat: () => void; bitti: (ileti: string) => void }) {
  const istemci = useQueryClient();
  const [anahtar] = useState(() => anahtarOku(taslak));
  const farklar = revizyonFarklari(onceki, taslak);
  const eksik = taslak.isler.filter((i) => isHatalari(i).length > 0);
  const uyarilar = taslak.isler.flatMap((i) => isUyarilari(i).map((m) => ({ ad: i.ad, m })));
  const form = useForm({
    ilk: { kurulKararNo: '', yururluk: '', degisiklikNotu: '' },
    dogrula: (d) => ({
      ...(d.degisiklikNotu.trim() === '' ? { degisiklikNotu: 'Ne değiştiğini bir cümleyle yazın.' } : {}),
      ...(d.kurulKararNo.trim() !== '' && d.yururluk === '' ? { yururluk: 'Karar no varsa yürürlük tarihi de yazılmalı.' } : {}),
    }),
    kaydet: async (d) => {
      const govde: ImzaYayimGovdesi = { ...anahtar, kurulKararNo: bosNull(d.kurulKararNo), yururluk: bosNull(d.yururluk), degisiklikNotu: d.degisiklikNotu };
      try {
        return await tekrarKorumaliGonder((deneme) => api.post<ImzaTaslakCevabi>('/imza-yetkileri/taslak/yayimla', govde, deneme));
      } finally {
        await istemci.invalidateQueries({ queryKey: ['imza-yetkileri'] });
      }
    },
    basarili: () => { bitti(`Revizyon ${String(taslak.no)} yayımlandı.`); },
    hataIletisi: 'Revizyon yayımlanamadı.',
  });
  return (
    <Pencere
      acik kapat={kapat} tur="yan" baslik="İncele ve yayımla"
      alt={(
        <>
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" disabled={eksik.length > 0} yukleniyor={form.gonderiliyor} onClick={() => { form.gonder(); }}>Revizyon {taslak.no} olarak yayımla</Dugme>
        </>
      )}
    >
      <div className="iy-form">
        {form.genelHata !== null && <Bant ton="hata">{form.genelHata}</Bant>}
        {eksik.length > 0 && <Bant ton="uyari" baslik={`${String(eksik.length)} iş tamamlanmadı`}>Bu işler tamamlanmadan revizyon yayımlanmaz: {eksik.map((i) => i.ad).join(', ')}.</Bant>}
        <section>
          <h3>Değişiklikler ({farklar.length})</h3>
          {farklar.length === 0 ? <p className="iy-ipucu">Son yayına göre değişiklik yok.</p>
            : <ul className="iy-farklar">{farklar.map((f, i) => <li key={i}><b>{f.baslik}</b><span>{f.degisiklik}</span></li>)}</ul>}
        </section>
        {uyarilar.length > 0 && (
          <section>
            <h3>Gözden geçirilecek ({uyarilar.length})</h3>
            {uyarilar.map((u) => <p key={`${u.ad} ${u.m}`} className="iy-neden"><b>{u.ad}:</b> {u.m}</p>)}
          </section>
        )}
        <div className="tc-form">
          <Girdi etiket="Yönetim Kurulu karar no" maxLength={60} ipucu="Boşsa revizyon yayımlanır ama yalnız düzenleyenler görür. Karar gelince yeni taslakla yeniden yayımlayın." {...form.alan('kurulKararNo')} />
          <Girdi etiket="Yürürlük tarihi" type="date" ipucu="Herkes bu günden sonra yeni revizyonu görür." {...form.alan('yururluk')} />
          <div className="tc-form-tam"><Girdi etiket="Ne değişti?" required maxLength={500} ipucu="Revizyon geçmişinde görünür." {...form.alan('degisiklikNotu')} /></div>
        </div>
      </div>
    </Pencere>
  );
}
