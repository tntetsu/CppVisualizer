#include <iostream>
#include <queue>
#include <stack>
#include <vector>
using namespace std;

int main() {
    // 頂点 0〜5 のグラフ（隣の頂点の一覧）
    vector<vector<int>> adj = {{1, 2}, {0, 3}, {0, 3, 4}, {1, 2, 5}, {2, 5}, {3, 4}};
    // 幅優先探索：queue で、近い頂点から順に調べる
    vector<int> dist(6, -1);
    queue<int> q;
    dist[0] = 0;
    q.push(0);
    while (!q.empty()) {
        int u = q.front();
        q.pop();
        for (int v : adj[u]) {
            if (dist[v] == -1) {
                dist[v] = dist[u] + 1;
                q.push(v);
            }
        }
    }
    for (int i = 0; i < 6; i++) {
        cout << i << ": " << dist[i] << endl;
    }
    // 深さ優先探索：stack で、最後に見つけた頂点から調べる
    vector<int> seen(6, 0);
    stack<int> st;
    st.push(0);
    while (!st.empty()) {
        int u = st.top();
        st.pop();
        if (seen[u]) {
            continue;
        }
        seen[u] = 1;
        cout << u << " ";
        for (int v : adj[u]) {
            if (!seen[v]) {
                st.push(v);
            }
        }
    }
    cout << endl;
    return 0;
}
