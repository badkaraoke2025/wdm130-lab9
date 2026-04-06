
WDDM130 Lab 9

This continues Lab 8 and adds:
- Update and Delete actions on the All Orders page
- Delete route that removes one order from MongoDB
- Edit page with pre-filled order data
- Update route that reuses validation and recalculates totals
- Admin-only protection for maintenance routes

Run locally:
1. Make sure MongoDB is running or set MONGODB_URI for Atlas
2. npm install
3. node app.js
4. Open http://localhost:3000

Default seed admin:
- username: admin
- password: admin123
- displayName: Admin
