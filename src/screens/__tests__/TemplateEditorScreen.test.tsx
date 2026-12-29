import { render, screen } from '@testing-library/react-native';

jest.mock('../../db/database', () => ({
  getWeeklyTemplate: jest.fn(() => Promise.resolve([])),
  updateTemplateDay: jest.fn(),
  updateTemplateExercises: jest.fn(),
}));

import TemplateEditorScreen from '../TemplateEditorScreen';

it('shows the hint and leaves the title to the navigation header', async () => {
  render(<TemplateEditorScreen />);

  expect(
    await screen.findByText('Edit the base weekly schedule. Changes apply to all future generated days.')
  ).toBeTruthy();
  expect(screen.queryByText('Template Editor')).toBeNull();
});
