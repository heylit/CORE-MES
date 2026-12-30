import { useMemo, useState } from 'react';
import { kapananForm } from '#paylasilan/kapanan-kalite-formlari.ts';
import { Dugme, Girdi, Menu, Pencere, Rozet, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import { sadelestir } from '../../../../ortak/veri/arama-metni.ts';
import type { FormIsleri } from '../formlar/isler.tsx';
import type { ListedekiForm } from '../formlar/sablonlar.ts';
import type { KmVerisi } from '../veri.ts';
import type { KmYetkisi } from '../yetki.ts';

const SON_KULLANILAN = 3;
// Kişinin en son doldurduğu formlar üstte durur; doldurma günü aynıysa sonra yazılan öndedir.
export function sonKullanilanlar(kayitlar: KmVerisi['frm'], kisi: string | null | undefined): string[] {
  const benim = kayitlar.filter((r) => !!kisi && r.dolduran === kisi && !!r.kod).sort((a, b) => (b.tarih ?? '').localeCompare(a.tarih ?? '') || (b._degisti ?? '').localeCompare(a._degisti ?? ''));
  return [...new Set(benim.map((r) => r.kod!))].slice(0, SON_KULLANILAN);
}

// Doldurulacak form aranan listeden seçilir; boş yazdırma ve tasarım satırın menüsündedir. `bos`: seçilen form doldurulmaz, boş yazdırılır.
export function FormSec({ veri, yetki, isler, emir, bos = false, ilkAra = '', kapat }: { veri: KmVerisi; yetki: KmYetkisi; isler: FormIsleri; emir: string | null; bos?: boolean; ilkAra?: string; kapat: () => void }) {
  const [ara, araYaz] = useState(ilkAra);
  const son = useMemo(() => sonKullanilanlar(veri.frm, veri.kisi), [veri.frm, veri.kisi]);
  const formlar = useMemo(() => {
    const p = sadelestir(ara).split(' ').filter(Boolean);
    const sira = (f: ListedekiForm): number => { const i = son.indexOf(f.kod); return kapananForm(f.kod) ? SON_KULLANILAN + 1 : i < 0 ? SON_KULLANILAN : i; };
    return isler.liste.filter((f) => { const m = sadelestir([f.kod, f.ad, f.std, f.ne, f.kat].join(' ')); return p.every((x) => m.includes(x)); }).sort((a, b) => sira(a) - sira(b));
  }, [isler.liste, ara, son]);
  const sonra = (is: () => void) => { kapat(); is(); };
  const ogeler = (f: ListedekiForm): MenuOgesi[] => [
    { anahtar: 'bos', baslik: 'Boş form yazdır', simge: 'printer', sec: () => { sonra(() => { isler.bosForm(f); }); } },
    ...(f.tip === 'dsl' && yetki.kaynak('tpl') ? [{ anahtar: 'tasarla', baslik: 'Formu düzenle', simge: 'tool' as const, sec: () => { sonra(() => { isler.tasarla(f); }); } }] : []),
    ...(f.kayit && yetki.silebilir('tpl') ? [{ anahtar: 'sil', baslik: f.ozel === 'degistirildi' ? 'Varsayılana dön' : 'Sil', simge: f.ozel === 'degistirildi' ? 'rotate' as const : 'trash' as const, ton: 'tehlike' as const, sec: () => { sonra(() => { isler.sablonuSil(f); }); } }] : []),
  ];
  return (
    <Pencere acik baslik={bos ? 'Boş form yazdır' : emir === null ? 'Form doldur' : `Form doldur: ${emir}`} kapat={kapat} yaziSorusu={false}
      alt={<>{!bos && yetki.kaynak('tpl') && <Dugme simge="plus" onClick={() => { sonra(() => { isler.tasarla(); }); }}>Yeni form tasarla</Dugme>}<Dugme onClick={kapat}>Vazgeç</Dugme></>}>
      <div className="tc-km-u-kart">
        <Girdi etiket="Form ara" type="search" value={ara} autoFocus onChange={(e) => { araYaz(e.target.value); }} />
        {formlar.length === 0 && <p className="tc-km-soluk">“{ara.trim()}” için form yok.</p>}
        <ul className="tc-km-kay-formlar">
          {formlar.map((f) => {
            const kapandi = kapananForm(f.kod);
            return (
              <li key={f.kod}>
                {kapandi
                  ? <span className="tc-km-kay-form"><span>{f.ad}<small>{f.kod} · Yerine: {kapandi.yer}</small></span><Rozet ton="pasif">kapandı</Rozet></span>
                  : (
                    <button type="button" className="tc-km-kay-form" onClick={() => { sonra(() => { if (bos) isler.bosForm(f); else isler.doldur(f, emir === null ? undefined : { emir }); }); }}>
                      <span>{f.ad}<small>{f.kod}</small></span>{!bos && son.includes(f.kod) && <small>Son kullanılan</small>}
                    </button>
                  )}
                {!kapandi && !bos && <Menu etiket={`${f.ad} işlemleri`} ogeler={ogeler(f)} />}
              </li>
            );
          })}
        </ul>
      </div>
    </Pencere>
  );
}
