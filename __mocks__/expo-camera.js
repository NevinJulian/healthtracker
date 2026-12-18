// Stub for expo-camera: the native camera view is unavailable in Jest's node
// testEnvironment. CameraView records its props so tests can inspect them.

const mockCameraViews = [];

function CameraView(props) {
  mockCameraViews.push(props);
  return null;
}

module.exports = {
  CameraView,
  useCameraPermissions: jest.fn(() => [
    { granted: false, canAskAgain: true, status: 'undetermined' },
    jest.fn(() => Promise.resolve({ granted: true })),
  ]),
  __cameraViews: mockCameraViews,
};
