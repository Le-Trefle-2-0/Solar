// The App Store listing (eas metadata:push), from store.config.json. What must not be committed comes
// from the environment of whoever pushes it: Apple's contact for the review, and the password of the
// review demo's account (review@demo.letrefle.org, scripts/deploy/demo.sh; see apps/mobile/README.md).
//
//   REVIEW_FIRST_NAME, REVIEW_LAST_NAME, REVIEW_EMAIL, REVIEW_PHONE (+33 …)
//   REVIEW_DEMO_PASSWORD (DEMO_REVIEW_PASSWORD of the server's shared/demo.env), REVIEW_DEMO_EMAIL if not the default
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
      demoUsername: process.env.REVIEW_DEMO_EMAIL || 'review@demo.letrefle.org',
      demoPassword: required('REVIEW_DEMO_PASSWORD', process.env.REVIEW_DEMO_PASSWORD),
      demoRequired: true,
    },
  },
});
