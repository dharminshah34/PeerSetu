export function validPassword(value) {
  return [...value].length>=8 && /\p{Lu}/u.test(value) && /[\p{P}\p{S}]/u.test(value);
}
