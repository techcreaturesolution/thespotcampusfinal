import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:the_spot_campus_student/services/api_service.dart';
import 'package:the_spot_campus_student/services/advanced_practice_service.dart';
import 'package:the_spot_campus_student/screens/preparation/practice_hub_screen.dart';
import 'package:the_spot_campus_student/screens/preparation/test_series_screen.dart';
import 'package:the_spot_campus_student/screens/preparation/scheduled_tests_screen.dart';
import 'package:the_spot_campus_student/screens/preparation/company_mocks_screen.dart';
import 'package:the_spot_campus_student/screens/preparation/mock_campaigns_screen.dart';
import 'package:the_spot_campus_student/screens/preparation/section_performance_screen.dart';
import 'package:the_spot_campus_student/screens/preparation/assignments_screen.dart';
import 'package:the_spot_campus_student/screens/preparation/improvement_reports_screen.dart';
import 'package:the_spot_campus_student/screens/preparation/practice_history_screen.dart';
import 'package:the_spot_campus_student/screens/preparation/test_notifications_screen.dart';
import 'package:the_spot_campus_student/screens/preparation/take_test_screen.dart';

class FakeApiService extends ApiService {
  final List<String> calls = [];
  bool throwOnGet = false;
  Map<String, dynamic> Function(String endpoint)? customGet;

  @override
  Future<Map<String, dynamic>> get(String endpoint) async {
    calls.add('GET $endpoint');
    if (throwOnGet) throw ApiException('Network failure', 500);
    if (customGet != null) return customGet!(endpoint);
    if (endpoint.startsWith('/student-practice/dashboard')) {
      return {
        'summary': {'active_test_series': 2, 'upcoming_scheduled_tests': 1, 'company_mocks_attempted': 3, 'pending_assignments': 1},
        'activities': {
          'items': [
            {'title': 'DSA Weekly Test', 'activity_type': 'test_series', 'status': 'IN_PROGRESS', 'due_date': '2026-12-20T10:00:00Z'}
          ],
          'total': 1
        },
        'recommendations': [
          {'title': 'Dynamic Programming', 'message': 'Focus on medium difficulty DP sets'}
        ],
      };
    }
    if (endpoint.startsWith('/test-series/student/dashboard')) {
      return {
        'available': [
          {'_id': 'ts1', 'title': 'Campus Placement Series 2026', 'category': 'Aptitude', 'total_tests': 5, 'difficulty_level': 'medium'}
        ],
        'enrolled': [],
        'in_progress': [],
        'completed': [],
        'upcoming': [],
      };
    }
    if (endpoint.startsWith('/scheduled-practice/student/dashboard')) {
      return {
        'upcoming': [
          {'_id': 'sp1', 'title': 'Sunday Mock Test', 'start_time': '2026-12-21T10:00:00Z', 'end_time': '2026-12-21T11:00:00Z', 'duration_minutes': 60}
        ],
        'today': [],
        'ongoing': [],
        'registered': [],
        'completed': [],
        'missed': [],
      };
    }
    if (endpoint.startsWith('/company-mock-templates/student/dashboard')) {
      return {
        'templates': [
          {'_id': 'cm1', 'title': 'TCS NQT Mock', 'company_name': 'TCS', 'role_name': 'Ninja', 'total_questions': 30, 'duration_minutes': 45, 'difficulty_level': 'medium'}
        ],
        'recommended': [],
        'in_progress': [],
        'completed': [],
        'recently_attempted': [],
      };
    }
    if (endpoint.startsWith('/company-mock-templates/student/analytics')) {
      return {'analytics': {'total_attempts': 4}};
    }
    if (endpoint.startsWith('/mock-campaigns/student/dashboard')) {
      return {
        'available': [
          {'_id': 'mc1', 'title': 'Winter Drive Simulation', 'start_date': '2026-12-25T09:00:00Z', 'status': 'UPCOMING'}
        ],
        'registered': [],
        'ongoing': [],
        'completed': [],
      };
    }
    if (endpoint.startsWith('/section-performance/student')) {
      return {
        'summary': {'overall_accuracy': 78, 'total_questions': 120},
        'sections': [
          {'section': 'Quantitative Aptitude', 'accuracy': 82, 'attempted': 50, 'correct': 41}
        ],
        'topics': [],
        'difficulty_breakdown': [],
        'recommendations': [],
      };
    }
    if (endpoint.startsWith('/assignments/student/dashboard')) {
      return {
        'all': [
          {'_id': 'as1', 'title': 'System Design Case Study', 'assignment_type': 'coding', 'total_marks': 100, 'submission_status': 'PENDING'}
        ],
        'active': [],
        'pending': [],
        'submitted': [],
        'evaluated': [],
        'overdue': [],
      };
    }
    if (endpoint.startsWith('/improvement-reports/student')) {
      return {
        'summary': {'average_accuracy': 76, 'total_attempts': 8, 'trend_direction': 'IMPROVING'},
        'insights': [{'title': 'Accuracy improved by 8% over 30 days'}],
        'attempt_comparisons': [],
        'recommendations': [],
      };
    }
    if (endpoint.startsWith('/practice-history/student')) {
      return {
        'timeline': {
          'items': [
            {'title': 'Aptitude Drill #1', 'activity_type': 'mock_test', 'status': 'COMPLETED', 'accuracy': 85, 'activity_date': '2026-12-01T10:00:00Z'}
          ],
          'total': 1
        }
      };
    }
    if (endpoint == '/test-notifications/student') {
      return {
        'notifications': [
          {'_id': 'n1', 'title': 'Test in 1 hour', 'message': 'Sunday Mock Test starts soon', 'is_read': false}
        ]
      };
    }
    if (endpoint == '/test-notifications/student/preferences') {
      return {'preferences': {'reminders_enabled': true, 'email_enabled': true}};
    }
    return {};
  }

  @override
  Future<Map<String, dynamic>> post(String endpoint, Map<String, dynamic> body) async {
    calls.add('POST $endpoint');
    return {'success': true};
  }

  @override
  Future<Map<String, dynamic>> put(String endpoint, Map<String, dynamic> body) async {
    calls.add('PUT $endpoint');
    return {'success': true};
  }

  @override
  Future<Map<String, dynamic>> patch(String endpoint, Map<String, dynamic> body) async {
    calls.add('PATCH $endpoint');
    return {'success': true};
  }

  @override
  Future<Map<String, dynamic>> delete(String endpoint) async {
    calls.add('DELETE $endpoint');
    return {'success': true};
  }
}

Widget _wrapWithProviders(FakeApiService api, Widget child) {
  return MultiProvider(
    providers: [
      Provider<ApiService>.value(value: api),
      Provider<AdvancedPracticeService>.value(value: AdvancedPracticeService(api)),
    ],
    child: MaterialApp(home: child),
  );
}

void main() {
  group('AdvancedPracticeService API contracts', () {
    test('builds expected Step 10 endpoints and query parameters', () async {
      final api = FakeApiService();
      final service = AdvancedPracticeService(api);

      await service.getPracticeDashboard(status: 'IN_PROGRESS', activityType: 'test_series', search: 'dsa', page: 2);
      await service.enrollInTestSeries('ts1');
      await service.startSeriesTest('ts1', 'item1');
      await service.registerScheduledTest('sp1');
      await service.cancelScheduledTestRegistration('sp1');
      await service.startScheduledTest('sp1');
      await service.startCompanyMock('cm1');
      await service.registerMockCampaign('mc1');
      await service.respondMockOffer('mc1', 'ACCEPTED');
      await service.getSectionPerformance(section: 'Aptitude', difficulty: 'medium');
      await service.submitAssignment('as1', textResponse: 'Solution', isDraft: false);
      await service.getImprovementReport(period: '7d');
      await service.getPracticeHistory(activityType: 'mock_test', page: 1);
      await service.updateNotificationPreferences({'reminders_enabled': false});
      await service.launchUnifiedAssessment('test_series', 'ts1');
      await service.saveUnifiedAnswers('att1', [{'question_id': 'q1', 'selected_option': 1}]);
      await service.submitUnifiedAttempt('att1', []);

      expect(api.calls, contains('GET /student-practice/dashboard?status=IN_PROGRESS&activity_type=test_series&search=dsa&sort=due_date&page=2&limit=10'));
      expect(api.calls, contains('POST /test-series/student/ts1/enroll'));
      expect(api.calls, contains('POST /test-series/student/ts1/tests/item1/start'));
      expect(api.calls, contains('POST /scheduled-practice/student/sp1/register'));
      expect(api.calls, contains('DELETE /scheduled-practice/student/sp1/register'));
      expect(api.calls, contains('POST /scheduled-practice/student/sp1/start'));
      expect(api.calls, contains('POST /company-mock-templates/student/cm1/start'));
      expect(api.calls, contains('POST /mock-campaigns/student/mc1/register'));
      expect(api.calls, contains('POST /mock-campaigns/student/mc1/offer/respond'));
      expect(api.calls, contains('GET /section-performance/student?section=Aptitude&difficulty=medium'));
      expect(api.calls, contains('POST /assignments/student/as1/submit'));
      expect(api.calls, contains('GET /improvement-reports/student?period=7d'));
      expect(api.calls, contains('GET /practice-history/student?activity_type=mock_test&sort=newest&page=1&limit=15'));
      expect(api.calls, contains('PUT /test-notifications/student/preferences'));
      expect(api.calls, contains('POST /student/assessments/test_series/ts1/start'));
      expect(api.calls, contains('PUT /student/assessments/attempts/att1/answers'));
      expect(api.calls, contains('POST /student/assessments/attempts/att1/submit'));
    });
  });

  group('Step 10 Flutter Screens', () {
    testWidgets('PracticeHubScreen renders summary and activities, and shows error retry on failure', (tester) async {
      tester.view.physicalSize = const Size(1080, 1920);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      final api = FakeApiService();
      await tester.pumpWidget(_wrapWithProviders(api, const PracticeHubScreen()));
      await tester.pumpAndSettle();

      expect(find.text('Practice Hub'), findsOneWidget);
      expect(find.text('Dynamic Programming'), findsOneWidget);
      expect(find.text('DSA Weekly Test'), findsOneWidget);

      final failApi = FakeApiService()..throwOnGet = true;
      await tester.pumpWidget(_wrapWithProviders(failApi, const PracticeHubScreen(key: ValueKey('fail'))));
      await tester.pumpAndSettle();
      expect(find.text('Retry'), findsOneWidget);
    });

    testWidgets('TestSeriesScreen, ScheduledTestsScreen, CompanyMocksScreen, MockCampaignsScreen render data', (tester) async {
      final api = FakeApiService();

      await tester.pumpWidget(_wrapWithProviders(api, const TestSeriesScreen()));
      await tester.pumpAndSettle();
      expect(find.text('Campus Placement Series 2026'), findsOneWidget);

      await tester.pumpWidget(_wrapWithProviders(api, const ScheduledTestsScreen()));
      await tester.pumpAndSettle();
      expect(find.text('Sunday Mock Test'), findsOneWidget);

      await tester.pumpWidget(_wrapWithProviders(api, const CompanyMocksScreen()));
      await tester.pumpAndSettle();
      expect(find.text('TCS NQT Mock'), findsOneWidget);

      await tester.pumpWidget(_wrapWithProviders(api, const MockCampaignsScreen()));
      await tester.pumpAndSettle();
      expect(find.text('Winter Drive Simulation'), findsOneWidget);
    });

    testWidgets('SectionPerformanceScreen, AssignmentsScreen, ImprovementReportsScreen, PracticeHistoryScreen, TestNotificationsScreen render data', (tester) async {
      final api = FakeApiService();

      await tester.pumpWidget(_wrapWithProviders(api, const SectionPerformanceScreen()));
      await tester.pumpAndSettle();
      expect(find.text('Quantitative Aptitude'), findsOneWidget);

      await tester.pumpWidget(_wrapWithProviders(api, const AssignmentsScreen()));
      await tester.pumpAndSettle();
      expect(find.text('System Design Case Study'), findsOneWidget);

      await tester.pumpWidget(_wrapWithProviders(api, const ImprovementReportsScreen()));
      await tester.pumpAndSettle();
      expect(find.text('Accuracy improved by 8% over 30 days'), findsOneWidget);

      await tester.pumpWidget(_wrapWithProviders(api, const PracticeHistoryScreen()));
      await tester.pumpAndSettle();
      expect(find.text('Aptitude Drill #1'), findsOneWidget);

      await tester.pumpWidget(_wrapWithProviders(api, const TestNotificationsScreen()));
      await tester.pumpAndSettle();
      expect(find.text('Test in 1 hour'), findsOneWidget);
    });

    testWidgets('TakeTestScreen renders question, autosaves option, and opens question palette', (tester) async {
      final api = FakeApiService();
      await tester.pumpWidget(
        Provider<ApiService>.value(
          value: api,
          child: MaterialApp(
            onGenerateRoute: (_) => MaterialPageRoute(
              settings: const RouteSettings(
                name: '/preparation/take-test',
                arguments: {
                  'attempt': {'_id': 'att1'},
                  'questions': [
                    {
                      '_id': 'q1',
                      'question_text': 'What is 2 + 2?',
                      'options': [
                        {'text': '3'},
                        {'text': '4'},
                      ],
                    },
                  ],
                  'mockTestTitle': 'Sample Step 10 Test',
                  'durationMinutes': 10,
                  'remainingSeconds': 600,
                },
              ),
              builder: (_) => const TakeTestScreen(),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('What is 2 + 2?'), findsOneWidget);
      await tester.tap(find.text('4'));
      await tester.pump();
      expect(api.calls, contains('POST /preparation/mock-tests/save/att1'));

      await tester.tap(find.byTooltip('Question Palette'));
      await tester.pumpAndSettle();
      expect(find.text('Question Palette'), findsOneWidget);
    });
  });
}
