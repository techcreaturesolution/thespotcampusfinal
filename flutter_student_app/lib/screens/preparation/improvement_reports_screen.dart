import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../services/advanced_practice_service.dart';
import '../../widgets/step10_common_widgets.dart';

class ImprovementReportsScreen extends StatefulWidget {
  const ImprovementReportsScreen({super.key});

  @override
  State<ImprovementReportsScreen> createState() => _ImprovementReportsScreenState();
}

class _ImprovementReportsScreenState extends State<ImprovementReportsScreen> {
  static const _periods = [
    ('7d', '7 Days'),
    ('30d', '30 Days'),
    ('3m', '3 Months'),
    ('6m', '6 Months'),
    ('12m', '12 Months'),
  ];

  Map<String, dynamic>? _report;
  String _period = '30d';
  String _difficulty = '';
  bool _isLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadReport();
  }

  Future<void> _loadReport() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      final data = await service.getImprovementReport(period: _period, difficulty: _difficulty);
      if (!mounted) return;
      setState(() {
        _report = data;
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

  @override
  Widget build(BuildContext context) {
    final summary = Map<String, dynamic>.from(_report?['summary'] as Map? ?? {});
    final insights = List<dynamic>.from(_report?['insights'] as List? ?? []);
    final recs = List<dynamic>.from(_report?['recommendations'] as List? ?? []);
    final comparisons = List<dynamic>.from(_report?['attempt_comparisons'] as List? ?? []);

    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text('Improvement Reports', style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF1E293B))),
        backgroundColor: Colors.white,
        elevation: 0,
        iconTheme: const IconThemeData(color: Color(0xFF1E293B)),
      ),
      body: Column(
        children: [
          const SizedBox(height: 10),
          SizedBox(
            height: 44,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              children: _periods.map((p) {
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(p.$2, style: const TextStyle(fontSize: 12)),
                    selected: _period == p.$1,
                    onSelected: (_) {
                      setState(() => _period = p.$1);
                      _loadReport();
                    },
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(
            child: _isLoading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Step10ErrorState(message: _error!, onRetry: _loadReport)
                    : _report == null
                        ? const Step10EmptyState(
                            icon: Icons.auto_graph_outlined,
                            title: 'No improvement data yet',
                            subtitle: 'Attempt more tests to generate trend comparisons.',
                          )
                        : RefreshIndicator(
                            onRefresh: _loadReport,
                            child: ListView(
                              padding: const EdgeInsets.all(16),
                              children: [
                                Card(
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                                  child: Padding(
                                    padding: const EdgeInsets.all(16),
                                    child: Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceAround,
                                      children: [
                                        _kpi('Avg Accuracy', '${summary['average_accuracy'] ?? summary['overall_accuracy'] ?? 0}%'),
                                        _kpi('Attempts', '${summary['total_attempts'] ?? 0}'),
                                        _kpi('Trend', '${summary['trend_direction'] ?? 'STABLE'}'),
                                      ],
                                    ),
                                  ),
                                ),
                                if (insights.isNotEmpty) ...[
                                  const SizedBox(height: 16),
                                  const Text('Key Insights', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                                  const SizedBox(height: 8),
                                  ...insights.map((ins) => Card(
                                        child: ListTile(
                                          leading: const Icon(Icons.insights, color: Color(0xFF4F46E5)),
                                          title: Text((ins['title'] ?? ins['message'] ?? ins).toString(),
                                              style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                                        ),
                                      )),
                                ],
                                if (comparisons.isNotEmpty) ...[
                                  const SizedBox(height: 16),
                                  const Text('Attempt Comparisons', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                                  const SizedBox(height: 8),
                                  ...comparisons.map((c) {
                                    final item = Map<String, dynamic>.from(c as Map);
                                    return Card(
                                      child: ListTile(
                                        title: Text((item['title'] ?? item['test_title'] ?? 'Assessment').toString(),
                                            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                                        subtitle: Text('Latest: ${item['latest_accuracy'] ?? 0}% • Previous: ${item['previous_accuracy'] ?? 0}%'),
                                        trailing: Step10StatusBadge(
                                          label: '${item['delta'] ?? 0}%',
                                          color: step10StatusColor((item['direction'] ?? '').toString()),
                                        ),
                                      ),
                                    );
                                  }),
                                ],
                                if (recs.isNotEmpty) ...[
                                  const SizedBox(height: 16),
                                  const Text('Actionable Recommendations', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                                  const SizedBox(height: 8),
                                  ...recs.map((r) => Card(
                                        child: ListTile(
                                          leading: const Icon(Icons.check_circle_outline, color: Color(0xFF059669)),
                                          title: Text((r['message'] ?? r['title'] ?? r).toString(),
                                              style: const TextStyle(fontSize: 13)),
                                        ),
                                      )),
                                ],
                              ],
                            ),
                          ),
          ),
        ],
      ),
    );
  }

  Widget _kpi(String label, String value) {
    return Column(
      children: [
        Text(value, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: Color(0xFF4F46E5))),
        const SizedBox(height: 4),
        Text(label, style: const TextStyle(fontSize: 11, color: Color(0xFF64748B))),
      ],
    );
  }
}
