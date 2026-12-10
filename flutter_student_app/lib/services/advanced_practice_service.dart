import 'api_service.dart';

class AdvancedPracticeService {
  final ApiService _api;

  AdvancedPracticeService(this._api);

  String _withQuery(String path, Map<String, String?> params) {
    final entries = params.entries
        .where((e) => e.value != null && e.value!.trim().isNotEmpty)
        .map((e) => '${Uri.encodeQueryComponent(e.key)}=${Uri.encodeQueryComponent(e.value!.trim())}')
        .toList();
    if (entries.isEmpty) return path;
    return '$path?${entries.join('&')}';
  }

  // S10-08: Student Practice Dashboard
  Future<Map<String, dynamic>> getPracticeDashboard({
    String? status,
    String? activityType,
    String? search,
    String sort = 'due_date',
    int page = 1,
    int limit = 10,
  }) {
    return _api.get(_withQuery('/student-practice/dashboard', {
      'status': status,
      'activity_type': activityType,
      'search': search,
      'sort': sort,
      'page': '$page',
      'limit': '$limit',
    }));
  }

  // S10-02: Test Series
  Future<Map<String, dynamic>> getTestSeriesDashboard({String? search}) {
    return _api.get(_withQuery('/test-series/student/dashboard', {
      'search': search,
    }));
  }

  Future<Map<String, dynamic>> getTestSeriesDetail(String seriesId) {
    return _api.get('/test-series/student/$seriesId');
  }

  Future<Map<String, dynamic>> enrollInTestSeries(String seriesId) {
    return _api.post('/test-series/student/$seriesId/enroll', {});
  }

  Future<Map<String, dynamic>> startSeriesTest(String seriesId, String testItemId) {
    return _api.post('/test-series/student/$seriesId/tests/$testItemId/start', {});
  }

  // S10-03: Scheduled Practice Tests
  Future<Map<String, dynamic>> getScheduledTestsDashboard({String? search}) {
    return _api.get(_withQuery('/scheduled-practice/student/dashboard', {
      'search': search,
    }));
  }

  Future<Map<String, dynamic>> registerScheduledTest(String scheduleId) {
    return _api.post('/scheduled-practice/student/$scheduleId/register', {});
  }

  Future<Map<String, dynamic>> cancelScheduledTestRegistration(String scheduleId) {
    return _api.delete('/scheduled-practice/student/$scheduleId/register');
  }

  Future<Map<String, dynamic>> checkScheduledTestAvailability(String scheduleId) {
    return _api.get('/scheduled-practice/student/$scheduleId/availability');
  }

  Future<Map<String, dynamic>> startScheduledTest(String scheduleId) {
    return _api.post('/scheduled-practice/student/$scheduleId/start', {});
  }

  // S10-04: Company-Specific Mock Templates
  Future<Map<String, dynamic>> getCompanyMocksDashboard({
    String? search,
    String? companyId,
    String? difficultyLevel,
  }) {
    return _api.get(_withQuery('/company-mock-templates/student/dashboard', {
      'search': search,
      'company_id': companyId,
      'difficulty_level': difficultyLevel,
    }));
  }

  Future<Map<String, dynamic>> getCompanyMockAnalytics() {
    return _api.get('/company-mock-templates/student/analytics');
  }

  Future<Map<String, dynamic>> startCompanyMock(String templateId) {
    return _api.post('/company-mock-templates/student/$templateId/start', {});
  }

  // S10-05: Mock Placement Campaigns
  Future<Map<String, dynamic>> getMockCampaignsDashboard({String? search}) {
    return _api.get(_withQuery('/mock-campaigns/student/dashboard', {
      'search': search,
    }));
  }

  Future<Map<String, dynamic>> registerMockCampaign(String campaignId) {
    return _api.post('/mock-campaigns/student/$campaignId/register', {});
  }

  Future<Map<String, dynamic>> getMockCampaignProgress(String campaignId) {
    return _api.get('/mock-campaigns/student/$campaignId/progress');
  }

  Future<Map<String, dynamic>> respondMockOffer(String campaignId, String action) {
    return _api.post('/mock-campaigns/student/$campaignId/offer/respond', {
      'action': action,
    });
  }

  // S10-06: Section-wise Performance
  Future<Map<String, dynamic>> getSectionPerformance({
    String? section,
    String? difficulty,
    String? topic,
  }) {
    return _api.get(_withQuery('/section-performance/student', {
      'section': section,
      'difficulty': difficulty,
      'topic': topic,
    }));
  }

  Future<Map<String, dynamic>> compareAttempts(List<String> attemptIds) {
    return _api.post('/section-performance/student/compare', {
      'attempt_ids': attemptIds,
    });
  }

  // S10-07: Assignments
  Future<Map<String, dynamic>> getAssignmentsDashboard() {
    return _api.get('/assignments/student/dashboard');
  }

  Future<Map<String, dynamic>> getAssignmentDetails(String assignmentId) {
    return _api.get('/assignments/$assignmentId');
  }

  Future<Map<String, dynamic>> submitAssignment(
    String assignmentId, {
    required String textResponse,
    bool isDraft = false,
  }) {
    return _api.post('/assignments/student/$assignmentId/submit', {
      'is_draft': isDraft,
      'text_response': textResponse,
    });
  }

  // S10-09: Improvement Reports
  Future<Map<String, dynamic>> getImprovementReport({
    String period = '30d',
    String? dateFrom,
    String? dateTo,
    String? difficulty,
  }) {
    return _api.get(_withQuery('/improvement-reports/student', {
      'period': period,
      'date_from': period == 'custom' ? dateFrom : null,
      'date_to': period == 'custom' ? dateTo : null,
      'difficulty': difficulty,
    }));
  }

  // S10-10: Test Scheduling Notifications
  Future<Map<String, dynamic>> getTestNotifications() {
    return _api.get('/test-notifications/student');
  }

  Future<Map<String, dynamic>> markTestNotificationRead(String id) {
    return _api.patch('/test-notifications/student/$id/read', {});
  }

  Future<Map<String, dynamic>> getNotificationPreferences() {
    return _api.get('/test-notifications/student/preferences');
  }

  Future<Map<String, dynamic>> updateNotificationPreferences(Map<String, dynamic> prefs) {
    return _api.put('/test-notifications/student/preferences', prefs);
  }

  // S10-11: Practice History
  Future<Map<String, dynamic>> getPracticeHistory({
    String? activityType,
    String? status,
    String? search,
    String? dateFrom,
    String? dateTo,
    String sort = 'newest',
    int page = 1,
    int limit = 15,
  }) {
    return _api.get(_withQuery('/practice-history/student', {
      'activity_type': activityType,
      'status': status,
      'search': search,
      'date_from': dateFrom,
      'date_to': dateTo,
      'sort': sort,
      'page': '$page',
      'limit': '$limit',
    }));
  }

  // S10-12: Unified Exam Integration
  Future<Map<String, dynamic>> launchUnifiedAssessment(
    String sourceType,
    String sourceId, {
    Map<String, dynamic>? body,
  }) {
    return _api.post('/student/assessments/$sourceType/$sourceId/start', body ?? {});
  }

  Future<Map<String, dynamic>> getUnifiedAttemptState(String attemptId) {
    return _api.get('/student/assessments/attempts/$attemptId');
  }

  Future<Map<String, dynamic>> saveUnifiedAnswers(
    String attemptId,
    List<Map<String, dynamic>> answers,
  ) {
    return _api.put('/student/assessments/attempts/$attemptId/answers', {
      'answers': answers,
    });
  }

  Future<Map<String, dynamic>> submitUnifiedAttempt(
    String attemptId,
    List<Map<String, dynamic>> answers,
  ) {
    return _api.post('/student/assessments/attempts/$attemptId/submit', {
      'answers': answers,
    });
  }

  Future<Map<String, dynamic>> getUnifiedAttemptResult(String attemptId) {
    return _api.get('/student/assessments/attempts/$attemptId/result');
  }
}
