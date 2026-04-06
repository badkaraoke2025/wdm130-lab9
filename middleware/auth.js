
// Small guard middleware for any admin-only route.
// Keep it dumb and obvious: session flag present = allowed.
function isAuthenticated(req, res, next) {
  if (req.session && req.session.isAdmin) {
    return next();
  }
  return res.redirect('/login');
}

module.exports = { isAuthenticated };
