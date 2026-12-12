/* The warning beside a weapon its wielder is not proficient with: no proficiency bonus to hit with it. */

export const NO_PROF_TEXT = 'Not proficient: no proficiency bonus to hit with it';

export function NoProf() {
  return (
    <span className="no-prof" role="img" aria-label={NO_PROF_TEXT} title={NO_PROF_TEXT}>
      !
    </span>
  );
}
