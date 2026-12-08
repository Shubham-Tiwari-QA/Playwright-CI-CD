const { test, expect } = require('@playwright/test');
const {
  loadUserPreferenceConfig,
  assertRequired,
} = require('../../test-data/userPreference');
const { UserPreferencePage } = require('../../pages/UserPreferencePage');

test.describe('User Preference enrollment @stagelearn @user-preference', () => {
  /** @type {ReturnType<typeof loadUserPreferenceConfig>} */
  let config;

  test.beforeAll(() => {
    config = loadUserPreferenceConfig();
    assertRequired(config);
  });

  test.describe.configure({ mode: 'serial' });

  test('one — fill and submit 1-1 batch enrollment', async ({ page }) => {
    test.skip(
      !['one', 'both'].includes(String(config.formType || 'both').toLowerCase()),
      `USER_PREF_FORM_TYPE=${config.formType}`
    );

    const form = new UserPreferencePage(page, config);
    const track = await form.fillOneForm();
    expect(track.trackId).toBeTruthy();
    await form.submitAndExpectSuccess();
  });

  test('group — fill and submit group batch enrollment', async ({ page }) => {
    test.skip(
      !['group', 'both'].includes(String(config.formType || 'both').toLowerCase()),
      `USER_PREF_FORM_TYPE=${config.formType}`
    );

    const form = new UserPreferencePage(page, config);
    const schedule = await form.fillGroupForm();
    expect(['batch', 'batch-card', 'otherSchedule']).toContain(schedule.mode);
    await form.submitAndExpectSuccess();
  });
});
