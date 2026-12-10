import { D, FAMS } from './durum.ts';
import { kaliteninVarsayilanStandardi, kimyasalStandartlari, mekanikStandartlari } from './metal-standartlari.ts';
import { grade } from './taslak.ts';
import { kaliteAdi, ortakAstmKarsiliklari, standartTercihi } from '../../standart-adlari.ts';
import type { Standart } from '../../standart-adlari.ts';
import type { Taslak } from './tipler.ts';

export function gradeLabel(d: Taslak = D): string {
    const g = grade(d);
    if (!g)
        return '';
    // 3633: standardı seçilmiş kartta kalite adı seçili standarda göre (ASTM karşılığı varsa o); eski kartta kalitenin kendi adı.
    const ad = kaliteAdi(g, standartTercihi(d as unknown as { readonly [k: string]: unknown }), ortakAstmKarsiliklari(FAMS));
    const st = d.stds || [];
    if (!st.length)
        return ad;
    const en = st.some(x => /^EN\b/.test(x)), us = st.some(x => /^(ASTM|AMS|SAE|MIL)/.test(x));
    const k = g.eq && (g.eq['AISI/SAE'] ? 'AISI/SAE' : g.eq['AISI'] ? 'AISI' : null);
    if (!k)
        return ad;
    const v = String(g.eq[k]).replace(/^≈\s*/, '');
    if (ad.includes(v))
        return ad;
    const pre = k === 'AISI/SAE' ? 'SAE' : 'AISI';
    if (en && us)
        return `${ad} / ${pre} ${v}`;
    if (us && !en)
        return `${pre} ${v} (${ad})`;
    return ad;
}

export interface StandartOncesi { cls: string | null; form: string | null; grade: string | null; standart?: Standart | null }
// Yeni kartta kimyasal ve mekanik standart sınıf, kalite, form ve kartın seçtiği standarda (ASTM / EN) göre kendiliğinden seçilir.
// Hiç seçilmemişse doldurulur; önceki bağlamın varsayılanıyla aynıysa (elle seçilmemiş sayılır) yenisiyle değişir.
// 4356: kullanıcının kaldırdığı seçim (boş metin) yeniden doldurulmaz. Kayıtlı kart (id'li) değişmez: düzenlemeye açmak
// değişiklik talebi doğurmasın.
export function standartlariDoldur(d: Taslak, once?: StandartOncesi): Taslak {
    if (d.id || d.fam !== 'metal' || !d.cls)
        return d;
    const sinifler = FAMS.metal?.classes;
    const C = sinifler?.[d.cls], O = once?.cls ? sinifler?.[once.cls] : undefined;
    if (!C)
        return d;
    const tercih = standartTercihi(d as unknown as { readonly [k: string]: unknown });
    const oTercih = once && 'standart' in once ? (once.standart ?? null) : tercih;
    d.opts = d.opts || {};
    const yaz = (k: string, l: string[], eski: string) => {
        const yeni = kaliteninVarsayilanStandardi(l, C, d.grade, tercih);
        const cur = d.opts[k];
        if (!yeni)
            return;
        if (cur === undefined || cur === null || (cur === eski && cur !== yeni))
            d.opts[k] = yeni;
    };
    const oncekiKim = once ? kaliteninVarsayilanStandardi(kimyasalStandartlari(O), O, once.grade, oTercih) : '';
    const oncekiMek = once ? kaliteninVarsayilanStandardi(mekanikStandartlari(O, once.form), O, once.grade, oTercih) : '';
    yaz('kimstd', kimyasalStandartlari(C), oncekiKim);
    if (d.form)
        yaz('mekstd', mekanikStandartlari(C, d.form), oncekiMek);
    return d;
}
