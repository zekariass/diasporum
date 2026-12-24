import { configure } from '@testing-library/react-native';

// Screens render noticeably slower while the whole suite runs in parallel;
// the 1 s default for findBy*/waitFor made a few journey tests flaky.
configure({ asyncUtilTimeout: 3000 });
