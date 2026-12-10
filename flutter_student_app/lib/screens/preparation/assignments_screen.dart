import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../services/advanced_practice_service.dart';
import '../../widgets/step10_common_widgets.dart';

class AssignmentsScreen extends StatefulWidget {
  const AssignmentsScreen({super.key});

  @override
  State<AssignmentsScreen> createState() => _AssignmentsScreenState();
}

class _AssignmentsScreenState extends State<AssignmentsScreen> {
  static const _tabs = [
    ('all', 'All'),
    ('active', 'Active'),
    ('pending', 'Pending'),
    ('submitted', 'Submitted'),
    ('evaluated', 'Evaluated'),
    ('overdue', 'Overdue'),
  ];

  Map<String, dynamic>? _dashboard;
  String _activeTab = 'all';
  bool _isLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadDashboard();
  }

  Future<void> _loadDashboard() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      final data = await service.getAssignmentsDashboard();
      if (!mounted) return;
      setState(() {
        _dashboard = data;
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

  void _openAssignmentSheet(Map<String, dynamic> assignment) {
    final controller = TextEditingController(text: (assignment['text_response'] ?? '').toString());
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => Padding(
        padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 20),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text((assignment['title'] ?? 'Assignment').toString(),
                  style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
              const SizedBox(height: 6),
              Text('Type: ${assignment['assignment_type'] ?? 'General'} • Marks: ${assignment['total_marks'] ?? 0}',
                  style: const TextStyle(fontSize: 12, color: Color(0xFF64748B))),
              if ((assignment['description'] ?? '').toString().isNotEmpty) ...[
                const SizedBox(height: 10),
                Text(assignment['description'].toString(), style: const TextStyle(fontSize: 13)),
              ],
              if (assignment['marks_obtained'] != null) ...[
                const SizedBox(height: 10),
                Text('Score: ${assignment['marks_obtained']} / ${assignment['total_marks'] ?? 0}',
                    style: const TextStyle(fontWeight: FontWeight.w700, color: Color(0xFF059669))),
              ],
              const SizedBox(height: 14),
              TextField(
                controller: controller,
                maxLines: 5,
                decoration: InputDecoration(
                  labelText: 'Your Solution / Notes',
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                ),
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => _submit(assignment['_id'].toString(), controller.text, true, ctx),
                      child: const Text('Save Draft'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: ElevatedButton(
                      onPressed: () => _submit(assignment['_id'].toString(), controller.text, false, ctx),
                      child: const Text('Submit'),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _submit(String id, String text, bool isDraft, BuildContext sheetCtx) async {
    try {
      final service = Provider.of<AdvancedPracticeService>(context, listen: false);
      await service.submitAssignment(id, textResponse: text, isDraft: isDraft);
      if (sheetCtx.mounted) Navigator.pop(sheetCtx);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(isDraft ? 'Draft saved' : 'Assignment submitted')),
      );
      _loadDashboard();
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
        title: const Text('Assignments', style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF1E293B))),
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
                    ? Step10ErrorState(message: _error!, onRetry: _loadDashboard)
                    : items.isEmpty
                        ? const Step10EmptyState(
                            icon: Icons.task_alt_outlined,
                            title: 'No assignments in this category',
                            subtitle: 'Check All or Active tabs for your upcoming tasks.',
                          )
                        : RefreshIndicator(
                            onRefresh: _loadDashboard,
                            child: ListView.builder(
                              padding: const EdgeInsets.all(16),
                              itemCount: items.length,
                              itemBuilder: (ctx, i) {
                                final a = Map<String, dynamic>.from(items[i] as Map);
                                final status = (a['submission_status'] ?? (a['is_overdue'] == true ? 'OVERDUE' : 'PENDING')).toString();
                                return Card(
                                  margin: const EdgeInsets.only(bottom: 12),
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                                  child: ListTile(
                                    contentPadding: const EdgeInsets.all(16),
                                    title: Text((a['title'] ?? 'Assignment').toString(),
                                        style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                                    subtitle: Padding(
                                      padding: const EdgeInsets.only(top: 6),
                                      child: Text(
                                        'Type: ${a['assignment_type'] ?? 'General'} • Marks: ${a['total_marks'] ?? 0}\nDue: ${formatDateShort(a['due_date'])}',
                                        style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                                      ),
                                    ),
                                    trailing: Step10StatusBadge(label: status, color: step10StatusColor(status)),
                                    onTap: () => _openAssignmentSheet(a),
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
