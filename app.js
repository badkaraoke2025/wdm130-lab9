
// Lab 9 main server file.
// Keep the flow simple:
// 1) validate incoming form data
// 2) calculate money on the server
// 3) write/read MongoDB
// 4) render EJS views
// 5) protect admin-only pages with session checks
const express = require('express');
const path = require('path');
const mongoose = require('mongoose');
const session = require('express-session');
const { check, body, validationResult } = require('express-validator');
const Submission = require('./models/Submission');
const Admin = require('./models/Admin');
const { isAuthenticated } = require('./middleware/auth');

const app = express();

// Express app bootstrap. Everything hangs off this instance.

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: false }));

// Session middleware must be registered before routes that need login state.
app.use(session({
  secret: process.env.SESSION_SECRET || 'lab9-secret',
  resave: false,
  saveUninitialized: false
}));

// Copy a small slice of session state into res.locals so every EJS file can read it.
app.use((req, res, next) => {
  res.locals.isAdmin = !!(req.session && req.session.isAdmin);
  res.locals.adminName = req.session && req.session.adminName ? req.session.adminName : '';
  next();
});

const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/lab9DB';

// Connect once on startup. For this lab, seed one admin record if it does not exist.
mongoose.connect(mongoUri)
  .then(async () => {
    console.log('MongoDB connected');
    const existing = await Admin.findOne({ username: 'admin' });
    if (!existing) {
      await Admin.create({
        username: 'admin',
        password: 'admin123',
        displayName: 'Admin'
      });
      console.log('Default admin seeded');
    }
  })
  .catch(err => console.log('MongoDB connection error:', err.message));

// Single source of truth for blank form values.
function emptyFormData() {
  return {
    name: '',
    email: '',
    phone: '',
    postcode: '',
    lunch: '',
    tickets: '',
    campus: ''
  };
}

// Validation rules live in one array so create/update can reuse the same logic.
const orderValidation = [
  check('name').trim().notEmpty().withMessage('Name is required'),
  check('email').trim().notEmpty().withMessage('Email is required').bail().isEmail().withMessage('Email is not valid'),
  check('phone')
    .trim()
    .matches(/^\(?(\d{3})\)?[\.\-\/\s]?(\d{3})[\.\-\/\s]?(\d{4})$/)
    .withMessage('Phone is not in correct format'),
  check('postcode')
    .trim()
    .customSanitizer(value => value.toUpperCase())
    .matches(/^[A-Z][0-9][A-Z]\s[0-9][A-Z][0-9]$/)
    .withMessage('Post code is not in correct format'),
  check('lunch').notEmpty().withMessage('You must select a lunch option'),
  check('campus').notEmpty().withMessage('Please select a campus'),
  check('tickets')
    .notEmpty().withMessage('Tickets must be a valid number')
    .bail()
    .isNumeric().withMessage('Tickets must be a valid number')
    .bail()
    .custom(value => {
      if (Number(value) <= 0) throw new Error('Tickets must be greater than 0');
      return true;
    }),
  body('lunch').custom((value, { req }) => {
    if (value === 'yes' && Number(req.body.tickets) < 3) {
      throw new Error('Lunch can only be purchased when buying 3 or more tickets.');
    }
    return true;
  })
];

// Initial form load: no errors, no receipt.
app.get('/', (req, res) => {
  res.render('form', {
    pageTitle: 'Lab 9 - Ticket Order Form',
    currentPage: 'form',
    errors: [],
    data: emptyFormData(),
    result: null
  });
});

// If already logged in, do not show the login form again.
app.get('/login', (req, res) => {
  if (req.session.isAdmin) return res.redirect('/submissions');
  res.render('login', {
    pageTitle: 'Lab 9 - Admin Login',
    currentPage: 'login',
    error: '',
    data: { username: '' }
  });
});

// Login check is intentionally simple for the lab: one MongoDB admin record.
app.post('/login', async (req, res) => {
  const username = req.body.username || '';
  const password = req.body.password || '';

  const admin = await Admin.findOne({ username, password });

  if (!admin) {
    return res.render('login', {
      pageTitle: 'Lab 9 - Admin Login',
      currentPage: 'login',
      error: 'Invalid username or password.',
      data: { username }
    });
  }

  // Store only the minimum session data needed for auth + display.
  req.session.isAdmin = true;
  req.session.adminId = admin._id.toString();
  req.session.adminName = admin.displayName;

  res.redirect('/submissions');
});

// Destroy the session so protected pages become inaccessible again.
app.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

// Order submit route.
// Important: prices are recalculated here, not trusted from the browser.
app.post('/submit', orderValidation, async (req, res) => {
  const errors = validationResult(req).array();

  const data = {
    name: req.body.name || '',
    email: req.body.email || '',
    phone: req.body.phone || '',
    postcode: req.body.postcode ? req.body.postcode.toUpperCase() : '',
    lunch: req.body.lunch || '',
    tickets: req.body.tickets || '',
    campus: req.body.campus || ''
  };

  // On validation failure, re-render the form with the user's values preserved.
  if (errors.length > 0) {
    return res.status(400).render('form', {
      pageTitle: 'Lab 9 - Ticket Order Form',
      currentPage: 'form',
      errors,
      data,
      result: null
    });
  }

  // Money math stays on the server so the receipt and MongoDB record agree.
  const tickets = Number(req.body.tickets);
  let subtotal = tickets * 100;
  if (req.body.lunch === 'yes') subtotal += 60;
  const tax = subtotal * 0.13;
  const total = subtotal + tax;

  // Save only after validation passes and totals are recalculated.
  await Submission.create({
    name: data.name,
    email: data.email,
    phone: data.phone,
    postcode: data.postcode,
    campus: data.campus,
    tickets,
    lunch: data.lunch,
    subtotal,
    tax,
    total
  });

  res.render('form', {
    pageTitle: 'Lab 9 - Ticket Order Form',
    currentPage: 'form',
    errors: [],
    data: emptyFormData(),
    result: {
      ...data,
      tickets,
      subtotal,
      tax,
      total,
      savedMessage: 'Submission saved to MongoDB'
    }
  });
});

// Admin-only order listing.
app.get('/submissions', isAuthenticated, async (req, res) => {
  const submissions = await Submission.find().sort({ createdAt: -1 });
  res.render('submissions', {
    pageTitle: 'Lab 9 - All Orders',
    currentPage: 'submissions',
    submissions
  });
});

// Delete route.
// Using GET is acceptable for this lab handout, even though POST/DELETE would be better in production.
app.get('/orders/delete/:id', isAuthenticated, async (req, res) => {
  await Submission.findByIdAndDelete(req.params.id);
  res.redirect('/submissions');
});

// Edit page loader: fetch one order and pre-fill the form.
app.get('/orders/edit/:id', isAuthenticated, async (req, res) => {
  const order = await Submission.findById(req.params.id);
  // Fail closed: if the id is bad or the record is gone, go back to the list.
  if (!order) return res.redirect('/submissions');

  res.render('edit-order', {
    pageTitle: 'Lab 9 - Edit Order',
    currentPage: 'submissions',
    errors: [],
    orderId: req.params.id,
    data: {
      name: order.name,
      email: order.email,
      phone: order.phone,
      postcode: order.postcode,
      lunch: order.lunch,
      tickets: String(order.tickets),
      campus: order.campus
    }
  });
});

// Update route.
// Reuse the same validation rules as create so the business logic stays consistent.
app.post('/orders/edit/:id', isAuthenticated, orderValidation, async (req, res) => {
  const errors = validationResult(req).array();

  const data = {
    name: req.body.name || '',
    email: req.body.email || '',
    phone: req.body.phone || '',
    postcode: req.body.postcode ? req.body.postcode.toUpperCase() : '',
    lunch: req.body.lunch || '',
    tickets: req.body.tickets || '',
    campus: req.body.campus || ''
  };

  // On validation failure, re-render the form with the user's values preserved.
  if (errors.length > 0) {
    return res.status(400).render('edit-order', {
      pageTitle: 'Lab 9 - Edit Order',
      currentPage: 'submissions',
      errors,
      orderId: req.params.id,
      data
    });
  }

  // Money math stays on the server so the receipt and MongoDB record agree.
  const tickets = Number(req.body.tickets);
  let subtotal = tickets * 100;
  if (req.body.lunch === 'yes') subtotal += 60;
  const tax = subtotal * 0.13;
  const total = subtotal + tax;

  // Recalculate totals before update so edited orders stay internally consistent.
  await Submission.findByIdAndUpdate(req.params.id, {
    name: data.name,
    email: data.email,
    phone: data.phone,
    postcode: data.postcode,
    campus: data.campus,
    tickets,
    lunch: data.lunch,
    subtotal,
    tax,
    total
  });

  res.redirect('/submissions');
});

// Vercel ignores app.listen, but local Node runs need it.
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));