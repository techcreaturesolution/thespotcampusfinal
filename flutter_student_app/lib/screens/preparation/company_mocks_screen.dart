import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../services/advanced_practice_service.dart';
import '../../widgets/step10_common_widgets.dart';

class CompanyMocksScreen extends StatefulWidget {
  const CompanyMocksScreen({super.key});

  @override
  State<CompanyMocksScreen> createState() => _CompanyMocksScreenState();
}

class _CompanyMocksScreenState extends State<CompanyMocksScreen> {
  static const _tabs = [
    ('templates', 'All Mocks'),
    ('recommended', 'Recommended'),
    ('in_progress', 'In Progress'),
    ('completed', 'Completed'),
    ('recently_attempted', 'Recent'),
  ];

  Map<String, dynamic>? _dashboard;
  Map<String, dynamic>? _analytics;
  String _activeTab = 'templates';
  String _search = '';
  String _difficulty = '';
  bool _isLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadData();
  }

  Future<void> _loadData() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      final results = await Future.wait([
        service.getCompanyMocksDashboard(search: _search, difficultyLevel: _difficulty),
        service.getCompanyMockAnalytics(),
      ]);
      if (!mounted) return;
      setState(() {
        _dashboard = results[0];
        _analytics = results[1]['analytics'] as Map<String, dynamic>?;
        _isLoading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _isLoading = false;
      });
    }
  }

  Future<void> _startMock(Map<String, dynamic> template) async {
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      final data = await service.startCompanyMock(template['_id'].toString());
      if (!mounted) return;
      Navigator.pushNamed(context, '/preparation/take-test', arguments: {
        'attempt': data['attempt'],
        'questions': data['questions'],
        'mockTestTitle': (template['title'] ?? 'Company Mock').toString(),
        'durationMinutes': (template['duration_minutes'] as num?)?.toInt() ?? 45,
        'remainingSeconds': data['remaining_seconds'],
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final items = List<dynamic>.from(_dashboard?[_activeTab] as List? ?? []);

    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text('Company Mock Templates', style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF1E293B))),
        backgroundColor: Colors.white,
        elevation: 0,
        iconTheme: const IconThemeData(color: Color(0xFF1E293B)),
      ),
      body: Column(
        children: [
          if (_analytics != null)
            Container(
              margin: const EdgeInsets.fromLTRB(16, 12, 16, 0),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: const Color(0xFFEEF2FF), borderRadius: BorderRadius.circular(14)),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Total Company Mock Attempts', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(0xFF3730A3))),
                  Text('${_analytics!['total_attempts'] ?? 0}',
                      style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900, color: Color(0xFF4F46E5))),
                ],
              ),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    decoration: InputDecoration(
                      hintText: 'Search company or role...',
                      prefixIcon: const Icon(Icons.search),
                      filled: true,
                      fillColor: Colors.white,
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
                    ),
                    onSubmitted: (val) {
                      _search = val;
                      _loadData();
                    },
                  ),
                ),
                const SizedBox(width: 8),
                DropdownButton<String>(
                  value: _difficulty,
                  items: const [
                    DropdownMenuItem(value: '', child: Text('All')),
                    DropdownMenuItem(value: 'easy', child: Text('Easy')),
                    DropdownMenuItem(value: 'medium', child: Text('Medium')),
                    DropdownMenuItem(value: 'hard', child: Text('Hard')),
                  ],
                  onChanged: (val) {
                    setState(() => _difficulty = val ?? '');
                    _loadData();
                  },
                ),
              ],
            ),
          ),
          SizedBox(
            height: 44,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              children: _tabs.map((t) {
                final count = (_dashboard?[t.$1] as List?)?.length ?? 0;
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text('${t.$2} ($count)', style: const TextStyle(fontSize: 12)),
                    selected: _activeTab == t.$1,
                    onSelected: (_) => setState(() => _activeTab = t.$1),
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(
            child: _isLoading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Step10ErrorState(message: _error!, onRetry: _loadData)
                    : items.isEmpty
                        ? const Step10EmptyState(
                            icon: Icons.business_center_outlined,
                            title: 'No company mock templates',
                            subtitle: 'Try adjusting your search or difficulty filter.',
                          )
                        : RefreshIndicator(
                            onRefresh: _loadData,
                            child: ListView.builder(
                              padding: const EdgeInsets.all(16),
                              itemCount: items.length,
                              itemBuilder: (ctx, i) {
                                final t = Map<String, dynamic>.from(items[i] as Map);
                                final company = t['company_id'] is Map ? t['company_id']['companyName'] : (t['company_name'] ?? '');
                                return Card(
                                  margin: const EdgeInsets.only(bottom: 12),
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                                  child: Padding(
                                    padding: const EdgeInsets.all(16),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          children: [
                                            Expanded(
                                              child: Text((t['title'] ?? 'Company Mock').toString(),
                                                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                                            ),
                                            if (t['difficulty_level'] != null)
                                              Step10StatusBadge(
                                                label: t['difficulty_level'].toString().toUpperCase(),
                                                color: const Color(0xFF9333EA),
                                              ),
                                          ],
                                        ),
                                        if (company.toString().isNotEmpty) ...[
                                          const SizedBox(height: 4),
                                          Text('$company • ${t['role_name'] ?? 'General Role'}',
                                              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(0xFF475569))),
                                        ],
                                        const SizedBox(height: 8),
                                        Text('${t['total_questions'] ?? 0} Questions • ${t['duration_minutes'] ?? 45} min',
                                            style: const TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                                        const SizedBox(height: 12),
                                        SizedBox(
                                          width: double.infinity,
                                          child: ElevatedButton.icon(
                                            onPressed: () => _startMock(t),
                                            icon: const Icon(Icons.play_arrow_rounded),
                                            label: const Text('Start Company Mock'),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                );
                              },
                            ),
                          ),
          ),
        ],
      ),
    );
  }
}
