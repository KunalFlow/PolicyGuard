const AppError = require('../utils/AppError');

const MAX_REPORTED = 5;

/**
 * validate({ params, query, body }) checks each part against a Zod schema.
 * Controllers must read the result from req.validated, never from the raw request.
 */
function validate(schemas) {
  return (req, res, next) => {
    const validated = {};
    const problems = [];

    for (const [part, schema] of Object.entries(schemas)) {
      // Express leaves req.body undefined when no body is sent.
      const result = schema.safeParse(req[part] ?? {});
      if (result.success) {
        validated[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          problems.push(`${[part, ...issue.path].join('.')}: ${issue.message}`);
        }
      }
    }

    if (problems.length) {
      const extra = problems.length - MAX_REPORTED;
      const suffix = extra > 0 ? ` (and ${extra} more)` : '';
      throw new AppError(400, problems.slice(0, MAX_REPORTED).join('; ') + suffix);
    }

    req.validated = validated;
    next();
  };
}

module.exports = validate;
