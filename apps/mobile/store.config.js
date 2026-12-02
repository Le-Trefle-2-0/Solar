// The App Store listing (eas metadata:push), from store.config.json. What must not be committed comes
// from the environment of whoever pushes it: Apple's contact for the review, and the demo account
// made on the production server with `npm run create:review-account` (see apps/mobile/README.md).
//
//   REVIEW_FIRST_NAME, REVIEW_LAST_NAME, REVIEW_EMAIL, REVIEW_PHONE (+33 …)
//   REVIEW_DEMO_EMAIL, REVIEW_DEMO_PASSWORD
const base = require('./store.config.json');

const required = (name, value) => {
  if (!value) throw new Error(`${name} is not set: see apps/mobile/store.config.js`);
  return value;
};

module.exports = () => ({
  ...base,
  apple: {
    ...base.apple,
    review: {
      ...base.apple.review,
      firstName: required('REVIEW_FIRST_NAME', process.env.REVIEW_FIRST_NAME),
      lastName: required('REVIEW_LAST_NAME', process.env.REVIEW_LAST_NAME),
      email: required('REVIEW_EMAIL', process.env.REVIEW_EMAIL),
      phone: required('REVIEW_PHONE', process.env.REVIEW_PHONE),
      demoUsername: required('REVIEW_DEMO_EMAIL', process.env.REVIEW_DEMO_EMAIL),
      demoPassword: required('REVIEW_DEMO_PASSWORD', process.env.REVIEW_DEMO_PASSWORD),
      demoRequired: true,
    },
  },
});
