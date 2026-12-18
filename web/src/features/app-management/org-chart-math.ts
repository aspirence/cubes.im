/**
 * Organization chart ka dhancha.
 *
 * Do tarah se bana sakte hain: department ke andar designation ke level se
 * (jab kisi ne reporting manager likha hi na ho), ya seedhe reporting manager
 * se. Dono ka hisaab yahan hai — React ke bina, taaki jaancha ja sake. Screen
 * sirf dikhati hai.
 */

export type OrgPerson = {
  id: string;
  name: string;
  designation: string;
  department: string;
  /** Employee Details ka free-text field. Naam se match hota hai. */
  managerName: string;
};

export type OrgNode = { person: OrgPerson; reports: OrgNode[] };

/**
 * Designation kitna upar hai — 0 sabse upar.
 *
 * Yeh andaza hai, sach nahi: title me "head" ya "director" hai to sabse upar
 * maan liya jata hai. Isi liye yeh sirf tab chalta hai jab reporting manager
 * likha hi na ho, aur screen par saaf likha hai ki chart kis cheez se bana.
 */
export function designationRank(designation: string): number {
  const d = (designation ?? "").toLowerCase();
  if (/director|head|founder|ceo|cto|coo/.test(d)) return 0;
  if (/manager|lead/.test(d)) return 1;
  if (/senior|sr\.?\b/.test(d)) return 2;
  return 3;
}

/** Pehle level, phir naam — taaki list har baar ek hi tarah bane. */
export function sortPeople(people: OrgPerson[]): OrgPerson[] {
  return [...people].sort(
    (a, b) =>
      designationRank(a.designation) - designationRank(b.designation) ||
      a.name.localeCompare(b.name),
  );
}

export type OrgDepartment = {
  department: string;
  lead: OrgPerson;
  team: OrgPerson[];
};

/**
 * Har department, uska sabse senior aadmi upar.
 *
 * Department khali naam wale log "Unassigned" me jaate hain — unhe chhod dena
 * sabse bura hoga, kyunki chart ka kaam hi yeh batana hai ki kaun kahin nahi
 * baitha hua hai.
 */
export function departmentGroups(people: OrgPerson[]): OrgDepartment[] {
  const byDept = new Map<string, OrgPerson[]>();
  for (const p of people) {
    const key = p.department?.trim() || "Unassigned";
    const list = byDept.get(key);
    if (list) list.push(p);
    else byDept.set(key, [p]);
  }
  return [...byDept.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([department, list]) => {
      const sorted = sortPeople(list);
      return { department, lead: sorted[0], team: sorted.slice(1) };
    });
}

export type ReportingTree = {
  /** Jinke upar koi nahi (ya jinka manager mila hi nahi). */
  roots: OrgNode[];
  /** Jin logon ki chain ghoom kar wapas unhi par aa gayi. */
  cycleIds: string[];
  /** Kitne logon ka manager naam se mil gaya. */
  matched: number;
};

/**
 * Reporting manager ke naam se asli ped.
 *
 * Naam se match hota hai kyunki field free text hai — case aur aage-peeche ki
 * space chhod kar. Naam na mile to wo aadmi root ban jata hai, gayab nahi
 * hota.
 *
 * Chakkar (A → B → A) ko tod diya jata hai aur uske id lauta diye jaate hain:
 * bina iske screen apne aap ko hamesha ke liye render karti rehti, aur galat
 * data ka nateeja ek hang hota — jo dikhta hai bug jaisa, lekin hota hai ek
 * typo.
 */
export function reportingTree(people: OrgPerson[]): ReportingTree {
  const byName = new Map<string, string>();
  for (const p of people) {
    const key = p.name.trim().toLowerCase();
    if (!byName.has(key)) byName.set(key, p.id);
  }

  const managerOf = new Map<string, string>();
  for (const p of people) {
    const key = (p.managerName ?? "").trim().toLowerCase();
    if (!key) continue;
    const id = byName.get(key);
    if (id && id !== p.id) managerOf.set(p.id, id);
  }

  // Chakkar todo: har aadmi se upar chalte hain; wapas usi par aa gaye to
  // uska manager hata dete hain.
  const cycleIds: string[] = [];
  for (const p of people) {
    const seen = new Set<string>([p.id]);
    let at = managerOf.get(p.id);
    while (at) {
      if (seen.has(at)) {
        cycleIds.push(p.id);
        managerOf.delete(p.id);
        break;
      }
      seen.add(at);
      at = managerOf.get(at);
    }
  }

  const nodes = new Map<string, OrgNode>();
  for (const person of people) nodes.set(person.id, { person, reports: [] });

  const roots: OrgNode[] = [];
  for (const person of sortPeople(people)) {
    const node = nodes.get(person.id)!;
    const managerId = managerOf.get(person.id);
    const parent = managerId ? nodes.get(managerId) : undefined;
    if (parent) parent.reports.push(node);
    else roots.push(node);
  }

  return { roots, cycleIds, matched: managerOf.size };
}

/** Ped me kitne log hain — heading ki ginti ke liye. */
export function countTree(nodes: OrgNode[]): number {
  return nodes.reduce((sum, n) => sum + 1 + countTree(n.reports), 0);
}
