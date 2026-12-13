// queue・stack・priority_queue・set（ADR-034）：出力と、変数の状態の変化（gdb）を g++ と比べる
#include <iostream>
#include <queue>
#include <stack>
#include <set>
#include <vector>
#include <string>
#include <utility>
#include <functional>
using namespace std;

int sumAll(queue<int> q) {
    int total = 0;
    while (!q.empty()) {
        total += q.front();
        q.pop();
    }
    return total;
}

void addAll(set<string> &s, const vector<string> &words) {
    for (const string &w : words) {
        s.insert(w);
    }
}

int main() {
    queue<int> q;
    q.push(1);
    q.push(2);
    q.push(3);
    q.pop();
    q.front() = 10;
    q.back() += 5;
    cout << q.front() << " " << q.back() << " " << q.size() << endl;
    cout << sumAll(q) << endl;
    stack<char> s;
    string text = "(a[b]c)";
    for (char c : text) {
        if (c == '(' || c == '[') {
            s.push(c);
        } else if (c == ')' || c == ']') {
            s.pop();
        }
    }
    cout << s.empty() << endl;
    stack<int> st;
    st.push(1);
    st.emplace(2);
    st.top() *= 10;
    cout << st.top() << " " << st.size() << endl;
    priority_queue<int> pq;
    int xs[] = {5, 1, 4, 2, 3, 9, 0};
    for (int x : xs) {
        pq.push(x);
    }
    pq.pop();
    pq.pop();
    cout << pq.top() << " " << pq.size() << endl;
    priority_queue<int, vector<int>, greater<int>> mq;
    mq.push(3);
    mq.push(1);
    mq.push(2);
    cout << mq.top() << endl;
    vector<int> v = {4, 8, 1, 7, 3};
    priority_queue<int> heap(v.begin(), v.end());
    heap.pop();
    cout << heap.top() << endl;
    priority_queue<pair<int, string>, vector<pair<int, string>>, greater<pair<int, string>>> tasks;
    tasks.push({3, "c"});
    tasks.push(make_pair(1, "a"));
    tasks.emplace(2, "b");
    pair<int, string> t = tasks.top();
    tasks.pop();
    cout << t.first << t.second << " " << tasks.top().second << endl;
    set<int> seen = {5, 3, 5, 1};
    seen.insert(4);
    seen.insert(3);
    int n = seen.erase(5);
    int m = seen.erase(9);
    cout << n << m << " " << seen.count(4) << seen.count(5) << " " << seen.size() << endl;
    for (int x : seen) {
        cout << x << " ";
    }
    cout << endl;
    set<int, greater<int>> down(v.begin(), v.end());
    for (const auto &x : down) {
        cout << x << " ";
    }
    cout << endl;
    set<string> words;
    addAll(words, {"pear", "apple", "pear", "fig"});
    for (const string &w : words) {
        cout << w << " ";
    }
    cout << endl;
    set<pair<int, int>> cells;
    cells.insert({1, 2});
    cells.insert({0, 5});
    cells.insert({1, 2});
    cout << cells.size() << endl;
    vector<set<int>> groups = {{3, 1, 3}, {2}};
    groups[1].insert(0);
    cout << groups[0].size() << groups[1].size() << endl;
    queue<int> copy = q;
    copy.push(7);
    cout << copy.size() << " " << q.size() << endl;
    seen.clear();
    cout << seen.empty() << endl;
    return 0;
}
