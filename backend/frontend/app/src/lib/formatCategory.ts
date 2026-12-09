const ACRONYMS: Record<string, string> = { ui: 'UI', ux: 'UX', '3d': '3D', ai: 'AI', nft: 'NFT' };

/** "ui_ux_design" -> "UI/UX Design", "graphic-design" -> "Graphic Design". Accepts a string or the first of an array. */
export function formatCategory(value?: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return '';
  const words = String(raw).trim().split(/[\s_-]+/).filter(Boolean);
  return words
    .map((w) => ACRONYMS[w.toLowerCase()] ?? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ')
    .replace(/\bUI UX\b/, 'UI/UX');
}
