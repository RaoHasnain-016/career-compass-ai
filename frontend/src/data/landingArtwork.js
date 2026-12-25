// Keep sizes in sync with landing-reference.css so high-DPI screens can request
// a sharper source without sending the desktop artwork to every phone.
export const courseCoverSizes = "(max-width: 455px) min(74vw, 285px), (max-width: 820px) 40vw, (max-width: 1050px) 23vw, min(17vw, 240px)";

const artwork = {
  "hero-student": [950, 452, [640, 1440, 1900], "(max-width: 900px) clamp(429px, 109vw, 815px), clamp(763px, 70vw, 978px)"],
  doctor: [396, 270, [288, 594, 792], "(max-width: 520px) calc(100vw - 32px), (max-width: 820px) 51vw, min(34vw, 450px)"],
  "journey-compass": [404, 182, [202, 808], "(max-width: 560px) 32vw, (max-width: 900px) 24vw, min(31vw, 436px)"],
  "community-rocket": [166, 208, [332], "(max-width: 820px) min(35vw, 160px), min(13vw, 178px)"],
  "student-avatars": [110, 36, [220], "115px"],
  "story-avatar": [52, 52, [104], "52px"],
  "course-biology": [200, 68, [400], courseCoverSizes],
  "course-anatomy": [198, 68, [396], courseCoverSizes],
};

export function landingArtwork(name) {
  const [width, height, variants, sizes] = artwork[name];
  const base = `${import.meta.env.BASE_URL}landing-artwork/${name}`;
  const src = `${base}.webp`;
  const srcSet = [`${src} ${width}w`, ...variants.map((size) => `${base}-${size}.webp ${size}w`)].join(", ");
  return { src, srcSet, sizes, width, height };
}
