/** Something in the film files or in a scene is wrong. `where` names the scene, the text or the cue. */
export class FilmError extends Error {
  code: string;
  where: string;
  constructor(code: string, message: string, where = '') {
    super(message);
    this.name = 'FilmError';
    this.code = code;
    this.where = where;
  }
}
