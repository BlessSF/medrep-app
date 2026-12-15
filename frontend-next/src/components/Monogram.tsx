// Two-letter tile used as an avatar for companies and medreps.
// No images, no random colours: it always takes the branch colour.
export default function Monogram({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2)).toUpperCase();
  return <span className={`pf-mono pf-mono-${size}`} aria-hidden="true">{letters}</span>;
}