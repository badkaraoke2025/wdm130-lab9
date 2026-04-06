
const mongoose = require('mongoose');

// One hard-coded admin account is enough for this lab.
// In a real app, passwords would be hashed and there would be user management.
const adminSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  displayName: { type: String, required: true }
});

module.exports = mongoose.model('Admin', adminSchema);
